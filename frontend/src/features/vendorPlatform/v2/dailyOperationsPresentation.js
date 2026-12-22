export const dateLabel=day=>new Date(day+'T12:00:00Z').toLocaleDateString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',year:'numeric'});
export const timeLabel=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'—';
export const mealLabel=shift=>shift==='day'?'Lunch':shift==='night'?'Dinner':'All meals';
const label = {
  ready_for_review:'Ready for review',
  waiting:'Review not open',
  due:'Automatic publication due',
  needs_attention:'Needs attention',
  automatic:'Automatic',
  manual:'Manual',
  not_created: 'Not loaded',
  draft: 'Draft',
  published: 'Published',
  not_published: 'Not published',
  awaiting: 'Awaiting response',
  pending: 'Pending',
  accepted: 'Accepted',
  rejected: 'Rejected',
  overdue: 'Response overdue',
  not_started: 'Not started',
  preparing: 'Preparing',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  not_delivered: 'Not delivered',
  not_prepared: 'Not prepared',
  disabled: 'Not enabled',
  unavailable: 'Unavailable',
  failed: 'Failed',
  sent: 'Sent (provider accepted)',
  partial: 'Partially sent',
  processing: 'Sending',
};
export const stateLabel = (value) => label[value] || value;
