import { useRef, useState } from 'react';
import { accountRequest, accountToken } from '../utils/accountApi';
import privacy from '../../backend/static/legal/privacy.html?raw';
import terms from '../../backend/static/legal/terms.html?raw';
import safety from '../../backend/static/legal/child-safety.html?raw';
import deletion from '../../backend/static/legal/delete-account.html?raw';

const pages = { Privacy: privacy, Terms: terms, 'Child safety': safety, 'Delete account': deletion };

export default function AccountSafety({ profile=false }: {profile?:boolean}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [page, select] = useState<keyof typeof pages>('Privacy');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  return <div className="flex flex-wrap justify-center gap-3 py-3 text-xs font-semibold text-violet-800">
    {(Object.keys(pages) as (keyof typeof pages)[]).map(key=>
      <button key={key} type="button" className={key==='Delete account'?'text-rose-800':''}
        onClick={()=>{select(key);setStatus('');modal.current?.showModal()}}>{key}</button>)}
    <dialog ref={modal} aria-label={page} className="m-auto w-[94vw] max-w-xl rounded-2xl p-4 text-slate-900 backdrop:bg-black/60"
      onClose={()=>modal.current?.querySelector('form')?.reset()}>
      <div className="flex items-center justify-between pb-2 text-base"><strong>{page}</strong>
        <button type="button" onClick={()=>modal.current?.close()} className="p-2 text-violet-800">Close</button></div>
      <iframe key={page} title={page} srcDoc={pages[page]} className="h-[48dvh] w-full rounded-lg"/>
      {profile && page==='Delete account' && accountToken() && <form className="mt-3 grid gap-2" onSubmit={async event=>{
        event.preventDefault();
        const form=event.currentTarget;
        const password=new FormData(form).get('password');
        setBusy(true);setStatus('');
        try {
          await accountRequest('deletion-request',{password},accountToken());
          setDone(true);
        } catch(error) {
          setStatus(error instanceof Error?error.message:'Could not send request. Use the email option above.');
        } finally {form.reset();setBusy(false)}
      }}>
        {done?<p role="status">Request received for manual review. Your account has not yet been deleted.</p>:<>
          <input className="rounded-lg border p-3 text-base" name="password" aria-label="Current password" type="password" autoComplete="current-password" required placeholder="Current password"/>
          <label><input type="checkbox" required/> I request permanent deletion of my account and its data.</label>
          <button disabled={busy} className="rounded-lg bg-rose-800 p-3 text-white">{busy?'Sending…':'Request account deletion'}</button>
          <p role="alert">{status}</p></>}
      </form>}
    </dialog>
  </div>
}
