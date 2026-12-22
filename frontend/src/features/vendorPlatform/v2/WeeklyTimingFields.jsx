import {defaultTiming} from './weeklySetupModel.js';
export function WeeklyTimingFields({shift,value,onChange,useDefault,onDefault,prefix=''}){
 const name=label=>prefix?`${prefix} ${label.toLowerCase()}`:label;
 const change=(key,v)=>onChange({...value,[key]:v,confirmed:false});
 return <section className="v2-timing-card" aria-label={`${shift==='night'?'Dinner':'Lunch'} timing settings`}>
 <h4>{shift==='night'?'Dinner':'Lunch'} timings</h4>
 <label className="vp-checkbox"><input type="checkbox" checked={useDefault} onChange={e=>{onDefault(e.target.checked);if(e.target.checked)onChange(defaultTiming(shift));}}/>{name('Use default timings')}</label>
 <p className="vp-help">{useDefault?'Suggested times are shown below. Clear “Use default timings” to customise this shift.':'Custom times apply only to this schedule.'} Confirm these times before saving.</p>
 {useDefault&&<p className="vp-help">Review opens {value.publish_time} {value.publish_day_offset===-1?'previous day':'on meal date'} · Response {value.response_time} {value.response_day_offset===-1?'previous day':'on meal date'} · Service {value.start_time}–{value.end_time} IST.</p>}
 <fieldset hidden={useDefault} disabled={useDefault} className="vp-weekly-fields">
 <div className="vp-field-pair"><label>{name('Review / publication starts')}<input type="time" required value={value.publish_time} onChange={e=>change('publish_time',e.target.value)}/></label><label>{name('Review / publication day')}<select value={value.publish_day_offset} onChange={e=>change('publish_day_offset',Number(e.target.value))}><option value={-1}>Previous day</option><option value={0}>Meal date</option></select></label></div>
 <div className="vp-field-pair"><label>{name('Response deadline')}<input type="time" required value={value.response_time} onChange={e=>change('response_time',e.target.value)}/></label><label>{name('Response day')}<select value={value.response_day_offset} onChange={e=>change('response_day_offset',Number(e.target.value))}><option value={-1}>Previous day</option><option value={0}>Meal date</option></select></label></div>
 <div className="vp-field-pair"><label>{name('Service starts')}<input type="time" required value={value.start_time} onChange={e=>change('start_time',e.target.value)}/></label><label>{name('Service ends')}<input required pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00" value={value.end_time} onChange={e=>change('end_time',e.target.value)}/></label></div>
 </fieldset>
 <label className="vp-checkbox"><input type="checkbox" required checked={value.confirmed} onChange={e=>onChange({...value,confirmed:e.target.checked})}/>{prefix?`I confirm ${prefix.toLowerCase()} operational times`:'I confirm these operational times for this schedule'}</label>
 </section>;
}
