const fields={draft:['action','id','requestId','value','vendorRef'],approve:['action','id','requestId'],receive:['action','id','requestId','value']};
const denied={FORBIDDEN:403,INVALID_COMMAND:400,ORDER_NOT_FOUND:404,ORDER_STATE:409,ORDER_EXISTS:409,DUPLICATE_REQUEST:409,REQUIRES_INDEPENDENT_APPROVAL:409,AMOUNT_MISMATCH:409};
const limit=4096;
function reply(status, body, headers={}) {
  return Response.json(body,{status,headers:{'cache-control':'no-store',...headers}});
}
async function boundedJSON(body) {
  if(!body) return null;
  const reader=body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0, raw='';
  try {
    for(;;) {
      const {value,done}=await reader.read();
      if(done) break;
      size+=value.byteLength;
      if(size>limit) { await reader.cancel(); return null; }
      raw+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(raw+decoder.decode());
  } catch { return null; }
  finally { reader.releaseLock(); }
}

// Unmounted pilot boundary. The injected resolver must validate the server session
// and obtain its active organization without using request body or identity headers.
export function procurementHandler({origin, resolveVerifiedSession, write}) {
  const target=new URL(origin);
  if(target.origin!==origin || target.protocol!=='https:' ||
     typeof resolveVerifiedSession!=='function' || typeof write!=='function') throw new TypeError('Invalid pilot configuration.');
  return async request=>{
    if(request.method!=='POST') return reply(405,{error:'METHOD_NOT_ALLOWED'},{allow:'POST'});
    if(new URL(request.url).origin!==origin || request.headers.get('origin')!==origin) return reply(403,{error:'FORBIDDEN'});
    if(request.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json') {
      return reply(415,{error:'UNSUPPORTED_MEDIA_TYPE'});
    }
    try {
      const identity=await resolveVerifiedSession(request);
      if(!identity) return reply(401,{error:'SIGN_IN_REQUIRED'});
      const command=await boundedJSON(request.body);
      if(!command || Array.isArray(command) || typeof command!=='object' ||
        typeof command.action!=='string' || !Object.hasOwn(fields,command.action)) return reply(400,{error:'INVALID_COMMAND'});
      const allowed=fields[command.action];
      const names=Object.keys(command);
      if(names.length!==allowed.length || !allowed.every(key=>Object.hasOwn(command,key))) return reply(400,{error:'INVALID_COMMAND'});
      const result=await write({subject:identity.subject,organization:identity.organization},command);
      return reply(200,{id:result.id,state:result.state});
    } catch (error) {
      if(error?.isPilotError && Object.hasOwn(denied,error.code)) return reply(denied[error.code],{error:error.code});
      return reply(503,{error:'PILOT_UNAVAILABLE'});
    }
  };
}
