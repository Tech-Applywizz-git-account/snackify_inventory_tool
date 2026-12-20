import {useEffect,useId,useRef,useState} from 'react';
import {Link,useLocation} from 'react-router-dom';
import {ArrowLeft,ChevronDown,KeyRound,LogOut,Menu,X} from 'lucide-react';
import {navigationFor,navigationHref,isItemActive,roleLabel} from './navigationPolicy.js';
import './navigation.css';
export function Header({identity,home,onLogout,busy}){
 const location=useLocation(),uid=useId();
 const [account,setAccount]=useState(false),[mobile,setMobile]=useState(false),[group,setGroup]=useState(null);
 const root=useRef(null),accountButton=useRef(null),mobileButton=useRef(null),groupButtons=useRef(new Map()),nav=useRef(null),accountPanel=useRef(null);
 const items=navigationFor(identity),role=roleLabel(identity),name=identity?.name||'Account';
 useEffect(()=>{setAccount(false);setMobile(false);setGroup(null);},[location.pathname,location.search,identity]);
 useEffect(()=>{const outside=e=>{if(!root.current?.contains(e.target)){setAccount(false);setMobile(false);setGroup(null);}};document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);},[]);
 useEffect(()=>{const media=window.matchMedia('(max-width: 1120px)');const changed=()=>{setAccount(false);setMobile(false);setGroup(null);};media.addEventListener('change',changed);return()=>media.removeEventListener('change',changed);},[]);
 function close(){setAccount(false);setMobile(false);setGroup(null);}
 function escape(e){if(e.key!=='Escape')return;if(account){setAccount(false);accountButton.current?.focus();}else if(group){groupButtons.current.get(group)?.focus();setGroup(null);}else if(mobile){setMobile(false);mobileButton.current?.focus();}e.stopPropagation();}
 function toggleAccount(){setGroup(null);setMobile(false);setAccount(value=>!value);}
 function toggleMobile(){setAccount(false);setGroup(null);setMobile(value=>!value);}
 function focusFirst(id){requestAnimationFrame(()=>document.getElementById(id)?.querySelector('a,button')?.focus());}
 return <header ref={root} className="v2-topbar" onKeyDown={escape} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))close();}}>
  <div className="v2-topbar-inner"><Link className="v2-brand" to={home} onClick={close} aria-label="Snackify home"><span aria-hidden="true">S</span>snackify</Link>
   <nav ref={nav} id={uid+'-nav'} className={'v2-topnav'+(mobile?' is-open':'')} aria-label={identity?.external&&identity.membership_role==='staff'?'Staff workspace':'Vendor workspace'}>
    {items.map(item=>item.children?<div className="v2-nav-group" key={item.key}>
     <button ref={element=>{if(element)groupButtons.current.set(item.key,element);else groupButtons.current.delete(item.key);}} type="button" className={'v2-nav-link'+(isItemActive(item,location.pathname)?' is-active':'')} aria-expanded={group===item.key} aria-controls={uid+'-'+item.key} onClick={()=>{setAccount(false);setGroup(group===item.key?null:item.key);}} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setAccount(false);setGroup(item.key);focusFirst(uid+'-'+item.key);}}}>{item.label}<ChevronDown size={15} aria-hidden="true"/></button>
     <div id={uid+'-'+item.key} className="v2-nav-dropdown" hidden={group!==item.key}>{item.children.map(child=><Link key={child.key} to={navigationHref(child.path,location.search)} aria-current={isItemActive(child,location.pathname)?'page':undefined} onClick={close}>{child.label}</Link>)}</div>
    </div>:<Link key={item.key} className="v2-nav-link" aria-current={isItemActive(item,location.pathname)?'page':undefined} to={navigationHref(item.path,location.search)} onClick={close}>{item.label}</Link>)}
   </nav>
   <div className="v2-topbar-actions"><div className="v2-profile"><button ref={accountButton} type="button" className="v2-profile-toggle" aria-label="Account menu" aria-expanded={account} aria-controls={uid+'-account'} onClick={toggleAccount} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setGroup(null);setMobile(false);setAccount(true);focusFirst(uid+'-account');}}}><span className="v2-avatar" aria-hidden="true">{name.trim().slice(0,1).toUpperCase()||'A'}</span><span className="v2-profile-label"><strong>{name}</strong><small>{role}</small></span><ChevronDown size={15} aria-hidden="true"/></button>
    <div ref={accountPanel} id={uid+'-account'} className="v2-profile-panel" hidden={!account} aria-label="Account options"><div className="v2-profile-info"><strong>{name}</strong>{identity?.email&&<span>{identity.email}</span>}<small>{role}</small></div>
     {identity?.external&&identity.membership_role==='staff'&&<Link to="/vendor/change-password" onClick={close}><KeyRound size={17} aria-hidden="true"/>Change password</Link>}
     {identity&&!identity.external&&<Link to={identity.role==='finance'?'/dashboard':'/'} onClick={close}><ArrowLeft size={17} aria-hidden="true"/>Back to Snackify</Link>}
     {onLogout&&<div className="v2-profile-signout"><button type="button" aria-disabled={busy} onClick={onLogout}><LogOut size={17} aria-hidden="true"/>{busy?'Signing out…':'Sign out'}</button></div>}
    </div>
   </div><button ref={mobileButton} type="button" className="v2-mobile-toggle" aria-label={mobile?'Close navigation':'Open navigation'} aria-expanded={mobile} aria-controls={uid+'-nav'} onClick={toggleMobile}>{mobile?<X size={21} aria-hidden="true"/>:<Menu size={21} aria-hidden="true"/>}<span>{mobile?'Close':'Menu'}</span></button></div>
  </div>
 </header>;
}
