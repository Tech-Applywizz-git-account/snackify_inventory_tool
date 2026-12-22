import {useEffect,useRef} from 'react';
import {X} from 'lucide-react';

// Native modal semantics keep background controls inert and contain keyboard focus.
export function WeeklyDialog({title,details=false,busy=false,className='',context,onClose,children}) {
  const ref=useRef(null);
  const heading=useRef(null);
  useEffect(()=>{
    const dialog=ref.current;
    const previousOverflow=document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow='hidden';
    heading.current?.focus({preventScroll:true});
    return ()=>{dialog.close();document.body.style.overflow=previousOverflow;};
  },[]);
  return <dialog ref={ref} className={'v2-weekly-dialog'+(details?' v2-weekly-dialog-details':'')+' '+className}
    aria-labelledby="weekly-dialog-title" aria-modal="true" aria-busy={busy}
    onKeyDown={event=>{
      if(event.key!=='Tab')return;
      const controls=Array.from(ref.current.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')).filter(el=>el.getClientRects().length);
      const first=controls[0],last=controls.at(-1);
      if(!first){event.preventDefault();heading.current?.focus();}
      else if(event.shiftKey && (document.activeElement===first || document.activeElement===heading.current)){event.preventDefault();last.focus();}
      else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
    }}
    onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <header className="v2-weekly-dialog-header">
      <div><h3 id="weekly-dialog-title" tabIndex={-1} ref={heading}>{title}</h3>{context&&<p className="v2-dialog-context">{context}</p>}</div>
      <button type="button" className="vp-quiet" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={20} aria-hidden="true"/></button>
    </header>
    <div className="v2-weekly-dialog-body">{children}</div>
  </dialog>;
}
