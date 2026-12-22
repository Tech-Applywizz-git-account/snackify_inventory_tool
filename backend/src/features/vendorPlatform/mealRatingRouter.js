import {Router} from 'express';
import {jwtSessionId} from './nativeAuth.js';
export function createMealRatingRouter(service,{enabled=false}={}){
 const router=Router();
 router.get('/meal-ratings',async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!enabled)return res.status(404).json({code:'FEATURE_DISABLED',error:'Meal ratings are not enabled.'});
  if(!req.user)return res.status(401).json({code:'UNAUTHENTICATED',error:'Sign in to continue.'});
  try{return res.json({data:await service.list(req.user,jwtSessionId(req.jwt),req.query)});}catch(e){return res.status(e.status||503).json({code:e.code||'MEAL_RATINGS_UNAVAILABLE',error:e.status&&e.status<500?e.message:'Meal ratings are temporarily unavailable. Please retry.'});}
 });return router;
}
