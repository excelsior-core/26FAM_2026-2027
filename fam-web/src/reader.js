import {icon,escape as e} from './icons.js';
import {fetchObject} from './crypto.js';
import {attachmentLabel,downloadName} from './document-names.js';
import {renderPDF} from './pdf-viewer.js';
let generation=0,cleanups=[],popups=[];
const $=s=>document.querySelector(s),root=new URL('../',import.meta.url);
const url=p=>new URL(p,root).href;
const dataURL=(bytes,mime)=>new Promise(resolve=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(new Blob([bytes],{type:mime}));});
export async function previewHTML(bytes,attachment,keys){const doc=new DOMParser().parseFromString(new TextDecoder().decode(bytes),'text/html');
  for(const el of doc.querySelectorAll('base,meta[http-equiv],iframe,object,embed,form'))el.remove();
  for(const el of doc.querySelectorAll('script[src]')){const src=el.getAttribute('src');if(/katex(?:\.min)?\.js/.test(src))el.src=url('vendor/katex/katex.min.js');else if(/auto-render(?:\.min)?\.js/.test(src))el.src=url('vendor/katex/contrib/auto-render.min.js');else el.remove();}
  for(const el of doc.querySelectorAll('link[href]')){const href=el.getAttribute('href');if(/katex(?:\.min)?\.css/.test(href))el.href=url('vendor/katex/katex.min.css');else if(!href.startsWith('data:'))el.remove();}
  for(const style of doc.querySelectorAll('style'))style.textContent=style.textContent.replace(/@import\s+[^;]+;/g,'').replace(/url\(\s*['"]?https?:[^)]+\)/g,'none');
  for(const img of doc.querySelectorAll('img')){const src=img.getAttribute('src');if(src?.startsWith('data:'))continue;const resource=attachment.resources?.find(r=>r.url===src);if(resource&&!resource.missing&&keys){try{img.src=await dataURL(await fetchObject(resource,keys),resource.mime);}catch{img.removeAttribute('src');img.alt='Изображение недоступно';}}else{img.removeAttribute('src');img.alt=img.alt||'Внешнее изображение не загружено';}}
  const csp=doc.createElement('meta');csp.httpEquiv='Content-Security-Policy';csp.content=`default-src 'none'; script-src 'unsafe-inline' ${root.origin}${root.pathname}vendor/; style-src 'unsafe-inline' ${root.origin}${root.pathname}vendor/; font-src data: ${root.origin}${root.pathname}vendor/; img-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`;doc.head.prepend(csp);
  const fonts=doc.createElement('link');fonts.rel='stylesheet';fonts.href=url('vendor/fonts/lecture-fonts.css');doc.head.append(fonts);
  const styles=doc.createElement('style');styles.textContent='html{overflow-x:hidden}body{overflow-wrap:break-word}.katex-display{max-width:100%;overflow-x:auto;overflow-y:hidden}img,svg{max-width:100%}';doc.head.append(styles);
  // Source lectures expect localStorage for their own theme. In the opaque sandbox,
  // provide an ephemeral, frame-local adapter without weakening isolation.
  const shim=doc.createElement('script');shim.textContent=`(()=>{const values=new Map();const memory={getItem:k=>values.get(String(k))??null,setItem:(k,v)=>values.set(String(k),String(v)),removeItem:k=>values.delete(String(k)),clear:()=>values.clear(),key:i=>[...values.keys()][i]??null,get length(){return values.size}};for(const name of ['localStorage','sessionStorage'])Object.defineProperty(window,name,{value:memory,configurable:false});document.addEventListener('click',event=>{const anchor=event.target.closest?.('a[href^="#"]');if(!anchor)return;event.preventDefault();try{const target=document.getElementById(decodeURIComponent(anchor.getAttribute('href').slice(1)));target?.scrollIntoView({block:'start',behavior:'instant'});}catch{}},true);document.addEventListener('DOMContentLoaded',()=>{if(innerWidth<960)document.querySelectorAll('.layout-root').forEach(el=>el.classList.add('sidebar-collapsed'));});})();`;csp.after(shim);
  // Same-document anchors stay useful; external navigation is removed from the derived preview.
  for(const a of doc.querySelectorAll('a')){const href=a.getAttribute('href');if(!href?.startsWith('#')){a.removeAttribute('href');a.removeAttribute('target');}}
  return '<!doctype html>'+doc.documentElement.outerHTML;
}
function resetStage(){generation++;for(const dispose of cleanups.splice(0))dispose();}
export function clearReader({lockTabs=false}={}){resetStage();$('#reader')?.close();$('#reader-content')?.replaceChildren();$('#reader')?.classList.remove('split-reader');if(lockTabs){for(const p of popups){try{p.postMessage({type:'fam-lock'},location.origin);}catch{}}popups=[];}else popups=popups.filter(p=>!p.closed);}
function openTab(record,attachment,bytes,preview,toast){
  const channel=crypto.randomUUID(),u=new URL('lecture.html',root);u.searchParams.set('bridge',channel);
  const child=window.open(u.href,'_blank');if(!child){toast('Разрешите открытие новой вкладки в браузере.');return;}popups.push(child);
  const listener=ev=>{if(ev.origin!==location.origin||ev.source!==child||ev.data?.type!=='fam-ready'||ev.data.channel!==channel)return;window.removeEventListener('message',listener);child.postMessage({type:'fam-document',channel,record:{title:record.title,subject:record.subject,type:record.type,number:record.number,attachments:[{...attachment,name:downloadName(record,attachment)}]},attachment:attachment.id,bytes,preview},location.origin);};
  window.addEventListener('message',listener);setTimeout(()=>window.removeEventListener('message',listener),20000);
}
function download(record,attachment,bytes){const u=URL.createObjectURL(new Blob([bytes],{type:attachment.mime})),a=document.createElement('a');a.href=u;a.download=downloadName(record,attachment);a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);}
export async function showReader(record,keys,{attachment,saved=false,onSave,toast=()=>{}}={}){
  resetStage();const dialog=$('#reader');let selected=record.attachments.find(a=>a.id===attachment)||record.attachments.find(a=>a.mime==='text/html')||record.attachments[0];if(!selected)throw Error('Нет доступных вложений');
  const pdfs=record.attachments.filter(a=>a.mime==='application/pdf'),notes=record.attachments.filter(a=>a.mime==='text/html');let split=false,pdfSelected=pdfs.find(a=>a.role!=='note')||pdfs[0],noteSelected=notes[0];
  if(selected.mime==='application/pdf')pdfSelected=selected;else noteSelected=selected;
  $('#reader-content').innerHTML=`<header class="reader-header"><div class="reader-title"><div class="eyebrow">${e(record.subject)} / ${e(record.type)}</div><h2>${e(record.title)}</h2></div><div class="reader-actions">${onSave?`<button class="icon-btn bookmark-action ${saved?'saved':''}" id="save-record" aria-label="Избранное">${icon('bookmark')}</button>`:''}<button class="icon-btn" id="close-reader" aria-label="Закрыть просмотр">${icon('close')}</button></div></header><div class="reader-controls"><div class="reader-mode" aria-label="Режим просмотра"><button data-reader-mode="single" aria-pressed="true">Один документ</button><button data-reader-mode="split" aria-pressed="false" ${!pdfs.length||!notes.length?'disabled title="Нужны PDF и HTML-конспект"':''}>${icon('split')} PDF + конспект</button></div><label class="split-size" hidden>Ширина PDF<input type="range" min="30" max="70" value="50" aria-label="Ширина PDF в split-view"><span>50%</span></label></div><div class="attachment-tabs" aria-label="Вложения">${record.attachments.map(a=>`<button data-attachment="${e(a.id)}" aria-pressed="${a.id===selected.id}">${e(attachmentLabel(record,a))}<small>${(a.bytes/1024/1024).toFixed(1)} МБ</small></button>`).join('')}</div><div class="document-workspace" id="document-workspace"></div>`;
  if(!dialog.open)dialog.showModal();$('#close-reader').onclick=()=>clearReader();dialog.oncancel=()=>clearReader();if(onSave)$('#save-record').onclick=()=>$('#save-record').classList.toggle('saved',onSave());
  const slider=$('.split-size input');slider.oninput=()=>{$('#document-workspace').style.setProperty('--pdf-width',slider.value+'%');$('.split-size span').textContent=slider.value+'%';};
  async function render(){resetStage();const mine=generation;dialog.classList.toggle('split-reader',split);$('.attachment-tabs').hidden=split;$('.split-size').hidden=!split;document.querySelectorAll('[data-reader-mode]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.readerMode==='split')===split)));document.querySelectorAll('[data-attachment]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.attachment===selected.id)));
    const workspace=$('#document-workspace');workspace.className=`document-workspace ${split?'is-split':''}`;workspace.replaceChildren();
    async function addPane(a,kind){const pane=document.createElement('section');pane.className='document-pane';pane.setAttribute('aria-label',attachmentLabel(record,a));const choices=kind==='pdf'?pdfs:kind==='note'?notes:[a];pane.innerHTML=`<header class="pane-header"><div>${choices.length>1?`<select aria-label="${kind==='pdf'?'Выбрать PDF':'Выбрать конспект'}">${choices.map(item=>`<option value="${e(item.id)}" ${item.id===a.id?'selected':''}>${e(attachmentLabel(record,item))}</option>`).join('')}</select>`:`<strong>${e(attachmentLabel(record,a))}</strong>`}${a.indexStatus==='scan'?'<small>Скан</small>':''}</div><div class="pane-actions"><button class="icon-btn" data-popout aria-label="Открыть ${e(attachmentLabel(record,a))} в новой вкладке" title="Новая вкладка" disabled>${icon('diagonal')}</button><button class="icon-btn" data-download aria-label="Скачать ${e(attachmentLabel(record,a))}" title="Скачать файл" disabled>${icon('download')}</button></div></header><div class="document-stage"><div class="reader-loading">Загрузка…</div></div>`;workspace.append(pane);const stage=pane.querySelector('.document-stage');
      if(pane.querySelector('select'))pane.querySelector('select').onchange=ev=>{const next=choices.find(x=>x.id===ev.target.value);if(kind==='pdf')pdfSelected=next;else noteSelected=next;render();};
      try{const bytes=await fetchObject(a.object,keys);if(mine!==generation)return;let preview;
        if(a.mime==='text/html'){preview=await previewHTML(bytes,a,keys);if(mine!==generation)return;const frame=document.createElement('iframe');frame.title=record.title+' — '+attachmentLabel(record,a);frame.sandbox='allow-scripts allow-modals';frame.referrerPolicy='no-referrer';frame.srcdoc=preview;stage.replaceChildren(frame);}
        else{
          const controller=new AbortController();
          cleanups.push(()=>controller.abort());
          await renderPDF(stage,bytes,controller.signal);
        }
        if(mine!==generation)return;pane.querySelector('[data-popout]').disabled=false;pane.querySelector('[data-download]').disabled=false;pane.querySelector('[data-popout]').onclick=()=>openTab(record,a,bytes,preview,toast);pane.querySelector('[data-download]').onclick=()=>download(record,a,bytes);
      }catch(err){if(mine!==generation)return;stage.innerHTML=`<div class="reader-loading"><p>Не удалось открыть материал: ${e(err.message)}</p><button class="primary-btn" data-retry>Повторить</button></div>`;stage.querySelector('[data-retry]').onclick=render;}
    }
    await Promise.all(split?[addPane(pdfSelected,'pdf'),addPane(noteSelected,'note')]:[addPane(selected,'single')]);
  }
  document.querySelectorAll('[data-attachment]').forEach(b=>b.onclick=()=>{selected=record.attachments.find(a=>a.id===b.dataset.attachment);if(selected.mime==='application/pdf')pdfSelected=selected;else noteSelected=selected;render();});
  document.querySelectorAll('[data-reader-mode]').forEach(b=>b.onclick=()=>{split=b.dataset.readerMode==='split';render();});
  await render();
}
