"""Live host-only Spring AI integration. Fictional ephemeral RSA issuer, actual banking Java services and H2; no Docker/Keycloak/Kafka or production records. Run only in the guarded local review worktree."""
from pathlib import Path
import base64,json,os,secrets,signal,socket,subprocess,threading,time,uuid,hashlib,sys
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
import httpx,jwt
from cryptography.hazmat.primitives.asymmetric import rsa
ROOT=Path(r'D:\E-Bank-Spring-AI-20261227'); QA=Path(r'D:\E-Bank-Spring-AI-QA-20261227'); JAVA=Path(r'C:\Program Files\Java\jdk-21\bin\java.exe'); H2=Path(r'C:\Users\pc\.m2\repository\com\h2database\h2\2.4.240\h2-2.4.240.jar'); PY=Path(sys.executable)
PORTS={'customer':18556,'accounts':18557,'credit':18558,'mcp':18863,'agent':18650,'gateway':18599,'jwks':18869}
ISSUER=f'http://127.0.0.1:{PORTS["jwks"]}/realms/ebank-realm'; JWKS=ISSUER+'/protocol/openid-connect/certs'
WEB=f'http://127.0.0.1:{PORTS["gateway"]}'; results=[]; children=[]; outputs=[]
def say(msg): print(msg,flush=True);results.append(msg)
def url(name):return f'http://127.0.0.1:{PORTS[name]}'
def b64(i):return base64.urlsafe_b64encode(i.to_bytes((i.bit_length()+7)//8,'big')).rstrip(b'=').decode()
key=rsa.generate_private_key(public_exponent=65537,key_size=2048);nums=key.public_key().public_numbers(); kid='fictional-'+uuid.uuid4().hex
JWK={'kty':'RSA','kid':kid,'use':'sig','alg':'RS256','n':b64(nums.n),'e':b64(nums.e)}
class Issuer(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  if self.path==urlsplit(JWKS).path: data={'keys':[JWK]}
  elif self.path==urlsplit(ISSUER).path+'/.well-known/openid-configuration':data={'issuer':ISSUER,'jwks_uri':JWKS}
  else:self.send_response(404);self.end_headers();return
  buf=json.dumps(data).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(buf)));self.end_headers();self.wfile.write(buf)
def token(sub,role):
 now=int(time.time());return jwt.encode({'iss':ISSUER,'aud':'ebank-api','sub':sub,'typ':'Bearer','sid':str(uuid.uuid4()),'realm_access':{'roles':[role]},'iat':now,'exp':now+1800},key,algorithm='RS256',headers={'kid':kid})
# Never read official .env. Use only newly generated disposable secrets in private QA folder.
def random_key():return secrets.token_hex(32)
secrets_env={k:random_key() for k in ['EBANK_BOT_KEY','EBANK_MCP_KEY','MCP_BOT_SECRET','MCP_AI_SECRET','MCP_AI_CONFIRM_SECRET','EBANK_AI_BOT_KEY','EBANK_AI_TELEGRAM_KEY']}
# Do not inherit real provider keys or real E-Bank credentials.
env={k:v for k,v in os.environ.items() if not k.startswith(('EBANK_','MCP_','TELEGRAM_','OPENAI_','SPRING_','EUREKA_'))}
env.update(secrets_env);env.update({'EBANK_ISSUER':ISSUER,'EBANK_JWKS':JWKS,'EBANK_DISCOVERY_ENABLED':'false','EBANK_DEMO_DATA':'true','EBANK_CUSTOMER_URL':url('customer'),'EBANK_CUSTOMER_BASE_URL':url('customer'),'EBANK_ACCOUNT_BASE_URL':url('accounts'),'CREDIT_BASE_URL':url('credit'),'EBANK_NOTIFICATION_BASE_URL':'http://127.0.0.1:18559','EBANK_ONBOARDING_ENABLED':'false','EBANK_TELEGRAM_BOT_USERNAME':'demo_credit_bot','EBANK_KAFKA_ENABLED':'false','EBANK_KAFKA_BOOTSTRAP':'127.0.0.1:19999','EBANK_AI_ENABLED':'true','EBANK_AI_PROVIDER':'ollama','EBANK_AI_MODEL':'qwen2.5:7b','EBANK_OLLAMA_URL':'http://127.0.0.1:11434','EBANK_AI_EXTERNAL_AUTHORIZED':'false','EBANK_OPENAI_KEY':'','EBANK_AI_TIMEOUT_SECONDS':'90','EBANK_AI_MCP_TIMEOUT_SECONDS':'8','EBANK_AI_MCP_URL':url('mcp')+'/ai-mcp','EBANK_FRONTEND_ORIGIN':WEB,'EBANK_AI_ROUTE':url('agent'),'EBANK_CUSTOMER_ROUTE':url('customer'),'EBANK_ACCOUNT_ROUTE':url('accounts'),'EBANK_CREDIT_ROUTE':url('credit')})
def spawn(name,args,extra=None,cwd=ROOT):
 log=(run_dir/(name+'.log')).open('xb');outputs.append(log)
 actual=dict(env);actual.update(extra or {});p=subprocess.Popen([str(a) for a in args],stdout=log,stderr=subprocess.STDOUT,cwd=cwd,env=actual,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0));children.append((name,p));return p
def wait(name,route='/actuator/health',deadline=140):
 until=time.monotonic()+deadline
 while time.monotonic()<until:
  for n,p in children:
   if p.poll() is not None:raise RuntimeError(f'{n} exited with {p.returncode}')
  try:
   resp=httpx.get(url(name)+route,timeout=2,trust_env=False)
   if resp.status_code==200:return
  except httpx.HTTPError:pass
  time.sleep(1.2)
 raise TimeoutError(name+' readiness timeout')
def java(name,jar,opts=None,h2=False):
 assert jar.is_file()
 a=[JAVA,'-Xms64m','-Xmx512m']
 if h2:a+=['-Dloader.path='+str(H2),'-cp',jar,'org.springframework.boot.loader.launch.PropertiesLauncher']
 else:a+=['-jar',jar]
 a+=['--server.address=127.0.0.1','--server.port='+str(PORTS[name]),'--eureka.client.enabled=false','--spring.main.banner-mode=off','--logging.level.root=WARN']+(opts or []);spawn(name,a)
 defno=0

def request(method,path,t=None,body=None,expect=200,**kw):
 h={'Authorization':'Bearer '+t} if t else {};r=httpx.request(method,WEB+path,headers=h,json=body,trust_env=False,timeout=130,**kw)
 if r.status_code not in ([expect] if isinstance(expect,int) else expect):raise AssertionError(f'{method} {path} status {r.status_code}, expected {expect}')
 if r.status_code==204 or not r.content:return None
 try:return r.json()
 except ValueError:
  if r.status_code>=400:return None
  raise
def get_count(t):return len(request('GET','/api/credits',t))
def post(path,t,sid,**kwargs):return request('POST','/api/ai/'+path,t,{'sessionId':sid,**kwargs})
# Genuine model tool invocation, not a deterministic router or injected answer.
def chat(t,sid,msg):
 start=time.monotonic();r=post('chat',t,sid,message=msg);say(f'LLM chat status={r.get("status")} duration={time.monotonic()-start:.2f}s data_keys={list((r.get("data") or {}).keys()) if isinstance(r.get("data"),dict) else []} pending={bool(r.get("pending"))}');return r

def main():
 global run_dir
 assert subprocess.check_output(['git','-C',str(ROOT),'branch','--show-current'],text=True).strip()=='feature/spring-ai-banking-agent'
 assert H2.is_file();assert JAVA.is_file();assert not env.get('EBANK_OPENAI_KEY')
 for port in PORTS.values():
  with socket.socket() as s:s.bind(('127.0.0.1',port))
 run_dir=QA/('host-live-'+uuid.uuid4().hex[:8]);run_dir.mkdir()
 # Bind fixture issuer only to loopback, no storage of JWT or private signing keys.
 server=ThreadingHTTPServer(('127.0.0.1',PORTS['jwks']),Issuer);threading.Thread(target=server.serve_forever,daemon=True).start()
 try:
  old_customer=Path(r'D:\E-Bank-Secure-Onboarding-20261226\Customer-Service\target\Customer-Service-0.0.1-SNAPSHOT.jar');assert hashlib.sha256(old_customer.read_bytes()).hexdigest()=='72fd4aeca9f868df5045a350a84f24d158e94a6636e0a20350baadace2834985'
  java('customer',old_customer,['--spring.datasource.url=jdbc:h2:file:'+str(run_dir/'customer').replace('\\','/'),'--spring.jpa.hibernate.ddl-auto=update'])
  java('accounts',ROOT/'ebank-service/target/ebank-service-0.0.1-SNAPSHOT.jar',['--spring.datasource.url=jdbc:h2:file:'+str(run_dir/'accounts').replace('\\','/'),'--spring.jpa.hibernate.ddl-auto=update'])
  java('credit',ROOT/'credit-service/target/credit-service-1.0.0.jar',['--spring.datasource.url=jdbc:h2:file:'+str(run_dir/'credits').replace('\\','/')+';MODE=PostgreSQL','--spring.datasource.username=sa','--spring.datasource.password=','--spring.jpa.hibernate.ddl-auto=update','--spring.flyway.enabled=false','--spring.kafka.listener.auto-startup=false'],True)
  spawn('mcp',[PY,'-m','uvicorn','app:app','--host','127.0.0.1','--port',str(PORTS['mcp']),'--no-access-log'],cwd=ROOT/'mcp-server')
  java('agent',ROOT/'ai-agent-service/target/ai-agent-service-0.0.1-SNAPSHOT.jar')
  java('gateway',ROOT/'gateway-service/target/gateway-service-0.0.1-SNAPSHOT.jar')
  for n in ['customer','accounts','credit','agent','gateway']:wait(n)
  wait('mcp','/health');say('PASS all six independently started actual local services on loopback; distinct H2 fixture databases; no Docker/Keycloak/Kafka')
  alice=token('f0b00000-0000-4000-8000-000000000001','CLIENT');bob=token('f0b00000-0000-4000-8000-000000000002','CLIENT');advisor=token('fictional-advisor','CONSEILLER');admin=token('fictional-admin','ADMIN')
  assert len(request('GET','/api/accounts',alice))==2;assert len(request('GET','/api/accounts',bob))==2;assert sum(float(a['balance']) for a in request('GET','/api/accounts',alice))==22950
  request('POST','/api/ai/chat',body={'sessionId':str(uuid.uuid4()),'message':'bonjour'},expect=401)
  request('POST','/internal/ai/telegram/chat',alice,{'sessionId':str(uuid.uuid4()),'telegramUserId':123,'message':'bonjour'},expect=[403,404]);say('PASS actual JWT-authenticated gateway, real OpenFeign accounts, no public internal AI route')
  docs=request('GET','/api/ai/openapi',alice);assert '/api/ai/chat' in docs['paths'];say('PASS actual authenticated generated OpenAPI')
  gate=QA/'GO_HOST_MODEL'; end=time.monotonic()+600
  while not gate.exists():
   if time.monotonic()>end:raise TimeoutError('waiting for exclusive local model test turn')
   time.sleep(2)
  sid=str(uuid.uuid4());n=get_count(alice);assert n==0
  x=chat(alice,sid,'Quel est mon solde total disponible en MAD ?');assert x.get('data') and float(x['data']['totalBalance'])==22950 and x['data']['accountCount']==2;assert not x.get('pending');say('PASS genuine Spring AI ChatClient/Ollama selected real MCP balance tool; real Customer/Account database result 22950 MAD')
  x=chat(alice,sid,'Prépare une demande de crédit de 1250 DH sur 6 mois.');p=x.get('pending');assert p and float(p['amount'])==1250 and p['durationMonths']==6;assert get_count(alice)==n;say('PASS actual AI/MCP preparation with exact amount/duration; credit DB unchanged')
  request('POST','/api/ai/confirm',bob,{'sessionId':sid,'operationId':p['operationId']},expect=[403,404,410]);assert get_count(alice)==n and get_count(bob)==0
  cancelled=post('cancel',alice,sid,operationId=p['operationId']);assert cancelled['status']=='CANCELLED';assert get_count(alice)==n;say('PASS cross-customer confirmation denied and explicit cancellation leaves database unchanged')
  # Explicit isolated fictional confirmation (never autonomous, no external data).
  x=chat(alice,sid,'Prépare un crédit de 2300 DH pour 12 mois.');p=x.get('pending');assert p and float(p['amount'])==2300 and p['durationMonths']==12;assert get_count(alice)==n
  done=post('confirm',alice,sid,operationId=p['operationId']);assert done['status']=='CONFIRMED' and done['data']['reference'].startswith('CR-');ref=done['data']['reference'];assert get_count(alice)==1;assert get_count(bob)==0
  again=post('confirm',alice,sid,operationId=p['operationId']);assert again.get('data',{}).get('reference')==ref and get_count(alice)==1
  request('GET','/api/credits/'+ref,bob,expect=404);say('PASS exact explicit confirmation writes one real credit; stable replay, owner isolation verified')
  decisionRef=request('GET','/api/credits/'+ref,alice);cid=decisionRef['id']
  request('POST','/api/advisor/credits/'+str(cid)+'/decision',advisor,{'status':'ACCEPTED','reason':'Fictional separated advisor verification'})
  assert request('GET','/api/credits/'+ref,alice)['status']=='ACCEPTED';say('PASS actual advisor-only decision persisted; AI did not make a credit decision')
  # Isolated real LLM+MCP admin/advisor reads; no personal data shared.
  ad=chat(advisor,str(uuid.uuid4()),'Donne les statistiques des demandes en attente.');assert ad['status']=='OK' and ad.get('data') is not None;say('PASS genuine advisor aggregate tool')
  am=chat(admin,str(uuid.uuid4()),'Donne la synthèse du portefeuille clients et comptes.');assert am['status']=='OK' and am.get('data') is not None;say('PASS genuine manager aggregate tool')
  request('DELETE','/api/ai/session?sessionId='+sid,alice,expect=204);request('POST','/api/ai/confirm',alice,{'sessionId':sid,'operationId':p['operationId']},expect=[403,404,410]);say('PASS clear session invalidates historical confirmation')
  say('HOST LIVE VERIFIED; JWT issuer is fictional, H2 instead of production DB, Kafka/notifications/Keycloak/Telegram network and Angular browser not covered in this run.')
 finally:
  server.shutdown();
  for _,p in reversed(children):
   if p.poll() is None:p.terminate()
  for _,p in reversed(children):
   try:p.wait(timeout=15)
   except subprocess.TimeoutExpired:p.kill();p.wait(timeout=5)
  for f in outputs:f.close()
  if any('HOST LIVE VERIFIED' in x for x in results):
   database='jdbc:h2:file:'+str(run_dir/'credits').replace('\\','/')+';MODE=PostgreSQL;IFEXISTS=TRUE;ACCESS_MODE_DATA=r'
   probe=subprocess.run([str(JAVA),'-cp',str(H2),'org.h2.tools.Shell','-url',database,'-user','sa','-password','','-sql',"SELECT COUNT(*) AS CREDIT_COUNT FROM CREDIT_REQUESTS; SELECT COUNT(*) AS EVENT_COUNT,COUNT(DISTINCT EVENT_ID) AS UNIQUE_IDS FROM CREDIT_OUTBOX; SELECT EVENT_TYPE,COUNT(*) AS TOTAL FROM CREDIT_OUTBOX GROUP BY EVENT_TYPE ORDER BY EVENT_TYPE;"],capture_output=True,text=True,timeout=20)
   if probe.returncode==0 and 'CREDIT_CREATED' in probe.stdout and 'CREDIT_DECIDED' in probe.stdout:
    (run_dir/'outbox-aggregate.txt').write_text(probe.stdout,encoding='utf-8');say('PASS persisted H2 outbox creation and decision event aggregates (broker not executed)')
   else:say('OPEN H2 outbox inspection did not complete; see isolated QA logs')
  (run_dir/'result.json').write_text(json.dumps({'checks':results,'scope':'actual services/real local model and MCP; fictional JWT issuer and H2; no Docker Kafka or Telegram network'},indent=2),encoding='utf-8')
if __name__=='__main__':
 try:main()
 except Exception as exc:print('FAILED HOST QA:',type(exc).__name__,str(exc)[:200] if isinstance(exc,(AssertionError,RuntimeError,TimeoutError)) else 'sanitized',flush=True);sys.exit(1)
