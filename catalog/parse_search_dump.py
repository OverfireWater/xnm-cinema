"""从原版搜索后的 Dart 堆转储里解析搜索结果条目。"""
import struct, sys, json, re
UTF8={b'\xb4\xe3\x05\x00',b'\xb4\xea\x05\x00',b'\xb4\xe2\x05\x00',b'\xb4\xeb\x05\x00'}
UTF16={b'\xb4\xf4\x05\x00',b'\xb4\xf2\x05\x00',b'\xb4\xf3\x05\x00'}
FIELDS=('vod_id','vod_name','vod_pic','type_id','vod_remarks','vod_year','vod_area','vod_actor','vod_lang')

def parse(path):
    b=open(path,'rb').read()
    def obj(off):
        cls=b[off:off+4]
        if cls not in (UTF8|UTF16):return None
        ln=struct.unpack('<I',b[off+8:off+12])[0]
        if ln<2 or ln>800:return None
        body=b[off+12:off+12+ln]
        if len(body)<ln:return None
        try:
            if cls in UTF16:return body.rstrip(b'\0').decode('utf-16le','ignore') or None
            return body.split(b'\0',1)[0].decode('utf-8','ignore') or None
        except:return None
    i=0;recs=[];cur=None
    while i<len(b)-12:
        v=obj(i)
        if v is None:i+=1;continue
        if v=='vod_id':
            if cur:recs.append(cur)
            cur={'off':i}
        elif cur is not None:
            if v in FIELDS:cur['_k']=v
            elif cur.get('_k'):
                cur[cur['_k']]=v;cur['_k']=None
        i+=12
    if cur:recs.append(cur)
    out=[]
    for r in recs:
        t=(r.get('vod_name') or '').strip()
        if not t or len(t)>60:continue
        out.append({'title':t,'year':(r.get('vod_year','') or '').replace('\x05',''),
            'area':r.get('vod_area',''),'lang':r.get('vod_lang',''),
            'actor':r.get('vod_actor',''),'remarks':r.get('vod_remarks',''),
            'pic':(r.get('vod_pic','') or '').replace('\x05','')})
    seen=set();ded=[]
    for x in out:
        k=(x['title'],x['remarks'])
        if k in seen:continue
        seen.add(k);ded.append(x)
    return ded

if __name__=='__main__':
    for p in sys.argv[1:]:
        rows=parse(p)
        print(p,len(rows),file=sys.stderr)
        json.dump(rows,open(p.replace('.bin','.json').replace('tools/','catalog/'),'w'),ensure_ascii=False,indent=2)
        for r in rows[:12]:print(' ',r['title'],'|',r['remarks'],'|',r['year'],r['area'])
