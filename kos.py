# Formül modellerini set/ içindeki görüntülerde çalıştırır: python3 kos.py texo|ppf|tt temiz|tarama
# texo/ : huggingface.co/alephpi/FormulaNet (onnx klasörü), ppf/ : m92/pp-formulanet-plus-s-onnx, tt/ : onnx-community/TexTeller-ONNX
# Görüntüler: python3 yap.py (formul.txt + pdflatex + pdftoppm). Gereken: onnxruntime, "tokenizers<1", numpy, Pillow.
import sys,json,time,glob,re
import numpy as np, onnxruntime as ort
from PIL import Image,ImageOps
from tokenizers import Tokenizer
sys.path.insert(0,'ppf')
import inference_example as ex
m,kind=sys.argv[1:3]; so=ort.SessionOptions(); so.intra_op_num_threads=1
S=lambda p: ort.InferenceSession(p,so)
if m in('ppf','ppq'):
    M=ex.PPFormulaNetOnnx(m,num_threads=1); run=lambda im:M.predict(im)
elif m=='texo':
    E,D,T=S('texo/encoder_model.onnx'),S('texo/decoder_model_merged.onnx'),Tokenizer.from_file('texo/tokenizer.json')
    cfg=json.load(open('texo/config.json')); g=json.load(open('texo/generation_config.json')); ch=3
    past={i.name:i for i in D.get_inputs() if i.name.startswith('past')}
    def run(im):
        x=ex.preprocess_formula_image(im); x=np.repeat(x,ch,1) if ch==3 else x
        h=E.run(None,{E.get_inputs()[0].name:x})[0]; ids=[g.get('decoder_start_token_id',cfg.get('decoder_start_token_id',0))]
        P={k:np.zeros([1 if not isinstance(d,int) and j==0 else (0 if not isinstance(d,int) else d) for j,d in enumerate(v.shape)],np.float32) for k,v in past.items()}; use=False
        for _ in range(600):
            f={'input_ids':np.array([ids if not use else ids[-1:]],np.int64),'encoder_hidden_states':h,**P}
            if any(i.name=='use_cache_branch' for i in D.get_inputs()): f['use_cache_branch']=np.array([use])
            o=dict(zip([q.name for q in D.get_outputs()],D.run(None,f))); t=int(o['logits'][0,-1].argmax())
            for k in P:
                n=o[k.replace('past_key_values','present')]
                if not(use and '.encoder.' in k): P[k]=n
            use=True
            if t==g.get('eos_token_id',2): break
            ids.append(t)
        return ex.postprocess_latex(T.decode(ids,skip_special_tokens=True))
else:
    E,D,T=S('tt/encoder_model_quantized.onnx'),S('tt/decoder_model_quantized.onnx'),Tokenizer.from_file('tt/tokenizer.json'); g=json.load(open('tt/generation_config.json')); ch=1
    def run(im):
        im=ex._crop_margin(im.convert('RGB')).convert('L'); k=min(448/im.width,448/im.height); im=im.resize((max(1,int(im.width*k)),max(1,int(im.height*k))),Image.BICUBIC)
        c=Image.new('L',(448,448),255); c.paste(im,(0,0)); x=((np.asarray(c,np.float32)/255-0.9545467)/0.15394445)[None,None].astype(np.float32); x=np.repeat(x,ch,1) if ch==3 else x
        h=E.run(None,{E.get_inputs()[0].name:x})[0]; ids=[0]
        for _ in range(300):
            t=int(D.run(['logits'],{'input_ids':np.array([ids],np.int64),'encoder_hidden_states':h})[0][0,-1].argmax())
            if t==2: break
            ids.append(t)
        return T.decode(ids,skip_special_tokens=True)
out=[];t=time.time()
for f in sorted(glob.glob(f'set/{kind}-*.png')):
    out.append(run(Image.open(f)))
    if time.time()-t>100: break
json.dump(out,open(f'cikti-{m}-{kind}.json','w'),ensure_ascii=False); print(m,kind,len(out),'formül',round((time.time()-t)/len(out),2),'sn/formül')
