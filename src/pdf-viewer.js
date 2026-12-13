const url=path=>new URL('../vendor/pdfjs/'+path,import.meta.url).href;

export async function renderPDF(stage,bytes,signal){
  const pdf=await import('../vendor/pdfjs/legacy/build/pdf.mjs');
  if(signal.aborted)return;
  pdf.GlobalWorkerOptions.workerSrc=url('legacy/build/pdf.worker.mjs');
  const task=pdf.getDocument({
    data:new Uint8Array(bytes.slice(0)),cMapUrl:url('cmaps/'),cMapPacked:true,
    standardFontDataUrl:url('standard_fonts/'),wasmUrl:url('wasm/'),isEvalSupported:false
  });
  const renderTasks=new Map();
  let observer,resize,timer;
  function dispose(){
    signal.removeEventListener('abort',dispose);
    clearTimeout(timer);
    observer?.disconnect();
    resize?.disconnect();
    renderTasks.forEach(renderTask=>renderTask.cancel());
    task.destroy().catch(()=>{});
  }
  signal.addEventListener('abort',dispose,{once:true});

  let doc;
  try{doc=await task.promise;}
  catch(error){
    if(signal.aborted)return;
    dispose();
    throw error;
  }
  if(signal.aborted)return;
  stage.innerHTML=`<div class="pdf-toolbar"><span>PDF · ${doc.numPages} стр.</span><label>Страница <input type="number" min="1" max="${doc.numPages}" value="1" aria-label="Страница PDF"></label><button class="pdf-go" aria-label="Перейти к странице PDF">Перейти</button></div><div class="pdf-pages"></div>`;
  const container=stage.querySelector('.pdf-pages'),visible=new Set(),elements=[];
  let width=0;

  async function renderPage(element){
    const number=Number(element.dataset.page);
    const targetWidth=String(Math.max(100,Math.min(container.clientWidth-24,1200)));
    if(element.dataset.width===targetWidth)return;
    element.dataset.width=targetWidth;
    renderTasks.get(number)?.cancel();
    let renderTask;
    try{
      const page=await doc.getPage(number);
      if(signal.aborted||element.dataset.width!==targetWidth)return;
      const base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Number(targetWidth)/base.width});
      const canvas=document.createElement('canvas'),ratio=Math.min(devicePixelRatio,1.5);
      canvas.width=Math.floor(viewport.width*ratio);
      canvas.height=Math.floor(viewport.height*ratio);
      canvas.setAttribute('aria-label',`Страница ${number}`);
      element.replaceChildren(canvas);
      element.style.minHeight='0';
      renderTask=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:[ratio,0,0,ratio,0,0]});
      renderTasks.set(number,renderTask);
      await renderTask.promise;
    }catch(error){
      if(!signal.aborted&&element.dataset.width===targetWidth&&error.name!=='RenderingCancelledException'){
        element.textContent='Не удалось показать страницу.';
        delete element.dataset.width;
      }
    }finally{
      if(renderTasks.get(number)===renderTask)renderTasks.delete(number);
    }
  }

  observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(isIntersecting){visible.add(target);renderPage(target);}
      else visible.delete(target);
    }
  },{root:stage,rootMargin:'400px'});
  for(let number=1;number<=doc.numPages;number++){
    const element=document.createElement('div');
    element.className='pdf-page';
    element.dataset.page=number;
    element.style.cssText='width:100%;min-height:640px';
    container.append(element);
    elements.push(element);
    observer.observe(element);
  }
  resize=new ResizeObserver(()=>{
    const next=container.clientWidth;
    if(Math.abs(next-width)<3)return;
    width=next;
    clearTimeout(timer);
    timer=setTimeout(()=>{if(!signal.aborted)visible.forEach(renderPage);},140);
  });
  resize.observe(container);
  const input=stage.querySelector('input');
  function go(){
    const number=Math.max(1,Math.min(doc.numPages,Math.floor(Number(input.value)||1)));
    input.value=number;
    elements[number-1].scrollIntoView({block:'start',behavior:'instant'});
    renderPage(elements[number-1]);
  }
  stage.querySelector('.pdf-go').onclick=go;
  input.onkeydown=event=>{if(event.key==='Enter')go();};
}
