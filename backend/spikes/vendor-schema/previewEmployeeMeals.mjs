import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import QRCode from 'qrcode';
import { getAllowedActions, getNextWorkingDay } from '../../src/lib/mealBookingPolicy.js';
import { menuForDate, validMealDate } from '../../src/lib/mealMenu.js';
import { createMealQrToken, istDateAndMinutes } from '../../src/features/mealCheckin/service.js';
import { fail, lock, row, rows, schema } from './staffOperationsRepository.mjs';

const startsOn='2027-02-01';
const endsOn='2027-02-04';
const isMeal=choice=>['veg','egg','non_veg'].includes(choice);
const findBooking=(db,actor,date)=>row(db,`
  SELECT id,meal_date::text,choice,booked_at,onion_slices FROM public.meal_bookings
  WHERE user_id=$1 AND meal_date=$2`,[actor,date]);

function dateParam(value){
  if(typeof value!=='string'||!validMealDate(value))fail(400,'INVALID_INPUT','Choose a valid meal date.');
  return value;
}

async function identity(db,req){
  const user=await row(db,`SELECT p.id,p.meals_blocked,
    coalesce(c.shift,'morning') AS shift
    FROM auth.sessions s JOIN public.profiles p ON p.id=s.user_id
    LEFT JOIN public.employee_cafeteria_preferences c ON c.user_id=p.id
    WHERE p.id=$1 AND s.id=$2 AND p.active AND p.role='staff'`,[req.user.id,req.fixture.session_id]);
  if(!user)fail(403,'FORBIDDEN','Sign in with a test employee account.');
  return user;
}

function eligibility(user,date,now){
  const options=menuForDate(date);
  let actions=getAllowedActions(date,user.shift,now);
  if(date<startsOn||date>endsOn)actions={canBook:false,canSkip:false,reason:'outside_demo_dates'};
  if(!options.length)actions={canBook:false,canSkip:false,reason:'closed'};
  if(user.meals_blocked)actions={canBook:false,canSkip:false,reason:'meals_blocked'};
  return {options,...actions};
}

export function createPreviewEmployeeMeals({db,clock,secret}){
  const meals=Router(), tickets=Router(), checkin=Router();
  const handle=fn=>async(req,res,next)=>{
    try{res.json(await fn(req));}
    catch(error){
      if(!error.status)return next(error);
      res.status(error.status).json({error:error.message,code:error.code});
    }
  };
  meals.get('/options',handle(async req=>{
    const user=await identity(db,req), now=clock();
    const date=dateParam(req.query.date??getNextWorkingDay(now));
    const options=eligibility(user,date,now);
    const booking=await findBooking(db,user.id,date);
    const already_booked=isMeal(booking?.choice);
    return {meal_date:date,working_day:options.options.length>0,...options,booking:booking??null,
      already_booked,canBook:options.canBook&&!already_booked,meals_blocked:user.meals_blocked};
  }));
  meals.get('/my-bookings',handle(async req=>{
    const user=await identity(db,req);
    const month=req.query.month;
    if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
      fail(400,'INVALID_INPUT','Choose a valid booking month.');
    return rows(db,`SELECT id,meal_date::text,choice,booked_at,onion_slices FROM public.meal_bookings
      WHERE user_id=$1 AND meal_date >= $2::date AND meal_date < $2::date + interval '1 month'
      ORDER BY meal_date`,[user.id,month+'-01']);
  }));
  meals.post('/book',handle(req=>{
    const date=dateParam(req.body?.date);
    const choice=req.body?.choice;
    return db.transaction(async tx=>{
      // Share the booking-table boundary used by count publication before checking frozen state.
      await tx.exec('LOCK TABLE public.meal_bookings IN ROW EXCLUSIVE MODE');
      const user=await identity(tx,req);
      await lock(tx,`preview-employee-meal:${user.id}:${date}`);
      const now=clock();
      const allowed=eligibility(user,date,now);
      if(user.meals_blocked)fail(403,'MEALS_BLOCKED','Meal booking is blocked for your account.');
      if(choice!=='skip'&&!allowed.options.includes(choice))
        fail(400,'INVALID_INPUT','Choose a meal offered on this day or skip.');
      if(!(choice==='skip'?allowed.canSkip:allowed.canBook))
        fail(400,'BOOKING_CLOSED','The meal booking and skip window is closed.');
      if(await row(tx,`SELECT 1 FROM ${schema}.vendor_services
        WHERE kind='service' AND meal_date=$1 AND shift=$2 AND current_revision_id IS NOT NULL`,
      [date,user.shift==='night'?'night':'day']))
        fail(409,'BOOKING_CLOSED','The service count has already been published.');
      const previous=await findBooking(tx,user.id,date);
      if(previous?.choice===choice)return {ok:true,booking:previous,idempotent:true,tokens_charged:0};
      if(isMeal(previous?.choice)&&isMeal(choice))
        fail(409,'ALREADY_BOOKED','Only one meal booking is allowed per day.');
      const slices=typeof req.body.onion_slices==='string'&&/^\d{1,2} slices?$/.test(req.body.onion_slices.trim())
        ?req.body.onion_slices.trim():'no onion';
      const booking=await row(tx,`INSERT INTO public.meal_bookings(id,user_id,meal_date,choice,booked_at,onion_slices)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,meal_date) DO UPDATE
          SET choice=excluded.choice,booked_at=excluded.booked_at,onion_slices=excluded.onion_slices
        RETURNING id,meal_date::text,choice,booked_at,onion_slices`,
      [previous?.id??randomUUID(),user.id,date,choice,now,choice==='non_veg'?slices:null]);
      return {ok:true,booking,tokens_charged:0,message:choice==='skip'?'Meal skipped.':'Meal booked.'};
    });
  }));
  tickets.get('/my-token',handle(async req=>{
    const user=await identity(db,req);
    const date=dateParam(req.query.date??istDateAndMinutes(clock()).date);
    const booking=await findBooking(db,user.id,date);
    return {booking:booking??null,shift:user.shift,resolved_date:date,canReprint:false,
      reprintWindowMessage:'Printing is disabled in this preview.'};
  }));
  checkin.get('/my-qr',handle(async req=>{
    const user=await identity(db,req);
    const date=dateParam(req.query.date??istDateAndMinutes(clock()).date);
    const booking=await findBooking(db,user.id,date);
    if(user.meals_blocked||!isMeal(booking?.choice))fail(404,'NOT_FOUND','No eligible meal booking found for this date.');
    const token=createMealQrToken({bookingId:booking.id,mealDate:date,secret});
    return {meal_date:date,choice:booking.choice,token,
      qr_code:await QRCode.toDataURL(token,{errorCorrectionLevel:'M',margin:1,width:256})};
  }));
  return {meals,tickets,checkin};
}
