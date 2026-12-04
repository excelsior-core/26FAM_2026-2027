import {DOCX_MIME,attachmentLabel} from './document-names.js';
import {renderPDF} from './pdf-viewer.js';
// Document-only window. No catalog, branding, key material or site controls.
const query=new URLSearchParams(location.search),channel=query.get('bridge'),parent=window.opener;
let objectURL,pdfController,received=false;
function status(message){document.body.replaceChildren();const p=document.createElement('p');p.id='status';p.setAttribute('role','status');p.textContent=message;document.body.append(p);return p;}
function release(){
  pdfController?.abort();
  if(objectURL)URL.revokeObjectURL(objectURL);
  objectURL=null;
  document.body.replaceChildren();
}
async function showPDF(bytes,name){
  const {signal}=pdfController=new AbortController();
  objectURL=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const download=document.createElement('a');
  download.href=objectURL;
  download.download=name;
  download.className='pdf-go';
  download.textContent='Скачать PDF';
  const stage=document.createElement('main');
  stage.className='document-stage tab-pdf';
  stage.textContent='Загрузка PDF…';
  document.body.replaceChildren(stage);
  try{
    await renderPDF(stage,bytes,signal);
    if(!signal.aborted)stage.querySelector('.pdf-toolbar').append(download);
  }catch{
    if(!signal.aborted)status('Не удалось открыть PDF. ').append(download);
  }
}
window.addEventListener('message',event=>{
  if(event.origin!==location.origin||event.source!==parent)return;
  if(event.data?.type==='fam-lock'){release();status('Доступ закрыт. Откройте конспект заново из библиотеки.');return;}
  const data=event.data;if(received||data?.type!=='fam-document'||data.channel!==channel)return;
  const attachment=data.record?.attachments?.find(a=>a.id===data.attachment);if(!attachment)return;
  received=true;history.replaceState(null,'',location.pathname);document.title=data.record.title+' — '+attachmentLabel(data.record,attachment);
  if(attachment.mime==='application/pdf'){
    showPDF(data.bytes,attachment.name);
    return;
  }
  const frame=document.createElement('iframe');frame.title=document.title;frame.referrerPolicy='no-referrer';
  if(attachment.mime==='text/html'||attachment.mime===DOCX_MIME){
    if(typeof data.preview!=='string'){status('Не удалось загрузить материал. Откройте его повторно.');return;}
    frame.sandbox=attachment.mime==='text/html'?'allow-scripts allow-modals':'';frame.srcdoc=data.preview;
  }else{status('Формат не поддерживается. Скачайте оригинал из библиотеки.');return;}
  document.body.replaceChildren(frame);
});
if(channel&&parent){parent.postMessage({type:'fam-ready',channel},location.origin);setTimeout(()=>{if(!received)status('Не удалось получить конспект. Откройте его заново из библиотеки.');},20000);}
else status('Для просмотра откройте конспект из библиотеки.');
window.addEventListener('pagehide',release);
