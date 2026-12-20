import{Link}from'../Links.jsx';import{formatPaise}from'../../financialMoney.js';
export function MonthlyFinance({finance,month,monthLabel}){
 return <section className="vp-card v2-monthly-finance" aria-label={'Finance for '+monthLabel}>
  <h2>Finance · {monthLabel}</h2><p className="v2-finance-period">Monthly invoices and balances, separate from the meal date above.</p>
  <dl className="v2-monthly-totals"><div><dt>Awaiting invoice review</dt><dd>{finance.submitted_count}</dd></div><div><dt>Awaiting vendor correction</dt><dd>{finance.returned_count}</dd></div><div><dt>Approved invoices</dt><dd>{finance.approved_count}</dd></div><div><dt>Outstanding on approved invoices</dt><dd>{formatPaise(finance.outstanding_paise)}</dd></div></dl>
  {!Array.isArray(finance.actions)?<p>Open invoices or payments to check the current tasks.</p>:finance.actions.length?<ul className="v2-finance-actions">{finance.actions.map(a=><li key={a.invoice_id||a.href}><div><Link to={a.href}>{a.label}</Link><span className="v2-finance-reference">Invoice {a.invoice_number}</span></div>{a.outstanding_paise!==undefined&&<span className="v2-finance-balance">Balance {formatPaise(a.outstanding_paise)}</span>}</li>)}</ul>:<p>No invoice tasks in this summary. Use the links below to review the full month.</p>}
  <p className="v2-finance-note">This summary covers up to five invoices. The links below open the full billing month.</p>
  <div className="v2-monthly-links"><Link to={'/vendor-finance?month='+month}>View all invoices</Link>{finance.payments_enabled&&<Link to={'/vendor-payments?month='+month}>View balances and payments</Link>}</div>
  {finance.payments_enabled&&finance.actions?.some(a=>['payment_review','credit_review'].includes(a.kind))&&<p className="v2-finance-note">Payment review checks the balance and any holds. Recording a payment does not transfer money.</p>}
 </section>;
}
