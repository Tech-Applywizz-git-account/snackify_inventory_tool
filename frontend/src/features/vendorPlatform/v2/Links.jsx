import {Link as RouterLink,useLocation} from 'react-router-dom';
import {contextQuery,isVendorWorkspacePath} from './routes.js';

export function Link({to,preserveContext=true,...props}){
  const location=useLocation();
  let next=to;
  if(preserveContext&&isVendorWorkspacePath(next)&&!next.includes('?')&&!next.includes('#')){
    const context=contextQuery(location.search);
    context.delete('invoice_id');
    context.delete('service_id');
    if(context.size)next+='?'+context;
  }
  return <RouterLink to={next} {...props}/>;
}
export {NavLink,Navigate,useNavigate,useParams,useLocation,useSearchParams} from 'react-router-dom';
