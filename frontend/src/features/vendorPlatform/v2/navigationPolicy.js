import {vendorSections} from '../navigationPolicy.js';
import {contextQuery,isVendorWorkspacePath} from './routes.js';
export function roleLabel(identity){if(identity?.external)return identity.membership_role==='owner'?'Vendor owner':identity.membership_role==='staff'?'Vendor staff':'Vendor access';return {admin:'Company admin',leadership:'Leadership',office_boy:'Office staff',facility_manager:'Facility manager',finance:'Finance'}[identity?.role]||'Account';}
export function navigationFor(identity){
 if(!identity)return [];
 const allowed=new Map(vendorSections(identity).map(item=>[item.path,item]));
 const link=(path,label)=>allowed.has(path)?{key:path,path,label}:null;
 const group=(key,label,children)=>{children=children.filter(Boolean);return children.length?{key,label,children}:null;};
 if(identity.external){
  if(identity.membership_role==='staff')return identity.access_scope==='full'?[link('/vendor/staff-home','My work')].filter(Boolean):[];
  if(identity.membership_role!=='owner')return [];
  return [link('/vendor','My work'),link('/vendor/services','Services'),link('/vendor/staff','Staff'),link('/vendor/meal-ratings','Feedback'),group('finance','Finance',[link('/vendor/invoices','Invoices'),link('/vendor/statement','Statement')])].filter(Boolean);
 }
 if(['admin','leadership'].includes(identity.role))return [link('/vendors','My work'),link('/vendor-operations','Daily meals'),group('operations','Operations',[link('/vendor-deliveries','Deliveries'),link('/vendor-office/scan','Office scanning'),link('/vendor-office/scan-comparison','Scan comparison')]),group('finance','Finance',[link('/vendor-finance','Invoices'),link('/vendor-payments','Payments')]),group('setup','Setup',[link('/vendor-admin','Businesses'),link('/vendor-weekly','Weekly setup')])].filter(Boolean);
 if(identity.role==='finance')return [link('/vendors','My work'),link('/vendor-finance','Invoices'),link('/vendor-payments','Payments')].filter(Boolean);
 if(identity.role==='office_boy')return [link('/vendors','My work'),link('/vendor-office/scan','Scan meals'),link('/vendor-deliveries','Deliveries')].filter(Boolean);
 if(identity.role==='facility_manager')return [link('/vendors','My work'),link('/vendor-deliveries','Deliveries')].filter(Boolean);
 return [];
}
export function navigationHref(path,search='') {const context=contextQuery(search);if(path==='/vendor/change-password')return path;context.delete('service_id');context.delete('invoice_id');return isVendorWorkspacePath(path)&&context.size?path+'?'+context:path;}
export function isItemActive(item,pathname){
 if(item.children)return item.children.some(child=>isItemActive(child,pathname));
 const target=item.path;
 if(target==='/vendor/staff-home'&&/^\/vendor\/services\/[^/]+\/scan$/.test(pathname))return true;
 if(target==='/vendor/scan'&&/^\/vendor\/services\/[^/]+\/scan$/.test(pathname))return true;
 if(target==='/vendor-office/scan'&&/^\/vendor-office\/services\/[^/]+\/scan$/.test(pathname))return true;
 if(target==='/vendor/staff'&&pathname.startsWith(target+'/'))return true;
 return pathname===target;
}
