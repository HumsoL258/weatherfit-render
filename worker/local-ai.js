import {AIError,aiJSON,aiRows,aiParse,aiBody,aiReadJSON,aiImage,aiOwnedGarments,aiReleaseInput,aiProductInputKey,aiExpire,outfitFeedbackContext,aiPreferences,validateAIAnalysis,validateProductAnalysis,validateAIAdvice,hasAITransparency} from './ai.js';

// Auth is performed by handleModelAgent before entering these owner-only routes.
export async function handleLocalAI(request,env,userId,{fetcher,getWeather}){
  const url=new URL(request.url),base='/api/modeling/agent/ai';
  if(!url.pathname.startsWith(base+'/'))return null;
  try{
    if(env.AI_PROVIDER!=='local')throw new AIError(409,'当前未启用本机 AI。');
    const db=env.DB,now=()=>new Date().toISOString();
    await aiExpire(env,userId);
    if(url.pathname===base+'/claim'&&request.method==='POST'){
      const agent=await db.prepare('SELECT * FROM local_model_agents WHERE user_id=?').bind(userId).first();
      if(!agent||!agent.ready||agent.paused||Date.now()-agent.last_seen>45000)return aiJSON({job:null});
      const ready=aiParse(agent.ai_capabilities_json,[]);
      const rows=await aiRows(db,"SELECT * FROM ai_jobs WHERE user_id=? AND provider='local' AND status='queued' ORDER BY created_at LIMIT 40",userId);
      const row=rows.find(j=>ready.includes(j.kind));if(!row)return aiJSON({job:null});
      const token=crypto.randomUUID();
      const changed=await db.prepare("UPDATE ai_jobs SET status='processing',stage='本机准备输入',lease_token=?,lease_until=?,updated_at=? WHERE id=? AND status='queued' AND NOT EXISTS(SELECT 1 FROM ai_jobs WHERE user_id=? AND status='processing' AND lease_until>?) AND NOT EXISTS(SELECT 1 FROM model_jobs WHERE user_id=? AND status='running' AND lease_until>?)").bind(token,Date.now()+600000,now(),row.id,userId,Date.now(),userId,Date.now()).run();
      if(!changed.meta.changes)return aiJSON({job:null});
      try{
        const input=aiParse(row.request_json),profile=await db.prepare('SELECT * FROM profiles WHERE id=?').bind(userId).first();
        const garments=await aiOwnedGarments(db,userId,aiParse(row.garment_ids,[]));
        let context={category:input.product?.category||garments[0]?.category},images=[];
        if(input.productAnalysis)context.productAnalysis={capture:input.productAnalysis.capture,text:input.productAnalysis.text};
        if(row.kind==='advice'){
          const weather=await getWeather(env,input.city||profile.city,fetcher),owned=await aiRows(db,"SELECT * FROM garments WHERE user_id=? AND status='可穿' ORDER BY created_at DESC LIMIT 60",userId);
          if(!owned.length)throw new AIError(409,'请先添加可穿衣物。');
          const pref=await db.prepare('SELECT preferences FROM style_preferences WHERE user_id=?').bind(userId).first();
          context={feedback:await outfitFeedbackContext(db,userId,input.scene),weather,preferences:aiPreferences(aiParse(pref?.preferences)),scene:input.scene,style:input.style,temperatureSensitivity:profile.sensitivity,request:input.prompt,wardrobe:owned.map(g=>({id:g.id,name:g.name,category:g.category,color:g.color,warmth:g.warmth,style:g.style,confirmedVisualAttributes:aiParse(g.analysis_json,null)}))};
          await db.prepare('UPDATE ai_jobs SET garment_ids=? WHERE id=? AND lease_token=?').bind(JSON.stringify(owned.map(g=>g.id)),row.id,token).run();
        }else{
          if(row.input_key)images.push({key:row.input_key,mime:row.input_mime});
          if(input.product)images.push({key:aiProductInputKey(row.id),mime:input.product.imageMime});
          for(const g of garments){if(row.kind==='tryon'&&g.status!=='可穿')throw new AIError(409,'所选衣物已不可穿。');images.push(row.kind==='tryon'&&g.cutout_key?{key:g.cutout_key,mime:'image/png'}:{key:g.image_key,mime:g.mime})}
        }
        const snapshot={context,images};
        await db.prepare('UPDATE ai_jobs SET local_snapshot_json=? WHERE id=? AND lease_token=?').bind(JSON.stringify(snapshot),row.id,token).run();
        return aiJSON({job:{id:row.id,kind:row.kind,family:'ai',leaseToken:token,context,images:images.map((_,i)=>`${base}/jobs/${row.id}/input/${i}`)}});
      }catch(error){await db.prepare("UPDATE ai_jobs SET status='failed',error=?,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND lease_token=?").bind(error instanceof AIError?error.message:'本机输入准备失败，请重试。',now(),row.id,token).run();await aiReleaseInput(env,row);throw error}
    }
    const match=url.pathname.match(/^\/api\/modeling\/agent\/ai\/jobs\/([a-f0-9-]{36})\/(status|retry|progress|complete|fail|input\/[01])$/);
    if(!match)throw new AIError(404,'本机 AI 接口不存在。');
    const row=await db.prepare("SELECT * FROM ai_jobs WHERE id=? AND user_id=? AND provider='local'").bind(match[1],userId).first();
    if(!row)throw new AIError(404,'任务不存在。');
    if(match[2]==='status'&&request.method==='GET')return aiJSON({status:row.status,stage:row.stage});
    if(match[2]==='retry'&&request.method==='POST'){
      // Recover an already-consented operation only when every input still exists.
      // Person photos and uploaded analysis photos have been deleted on failure.
      if(row.status!=='failed'||!['cutout','advice'].includes(row.kind)||Date.parse(row.created_at)<Date.now()-86400000)throw new AIError(409,'当前任务已过期或需要重新提交原照，不能恢复。');
      await aiReadJSON(request);
      if(row.kind==='cutout')await aiOwnedGarments(db,userId,aiParse(row.garment_ids,[]));
      const key=`${userId}:local-ai-retry:${row.id}`,slot=await db.prepare('INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<2 RETURNING count').bind(key,Date.now()+86400000).first();
      if(!slot)throw new AIError(429,'这次任务已恢复两次，请检查本机连接后重新提交。');
      await db.prepare("UPDATE ai_jobs SET status='queued',stage='连接恢复，等待本机',error=NULL,local_snapshot_json=NULL,lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND user_id=? AND status='failed'").bind(now(),row.id,userId).run();return aiJSON({ok:true});
    }
    if(row.status!=='processing'||row.lease_until<Date.now()||row.lease_token!==request.headers.get('X-WeatherFit-Lease'))throw new AIError(409,'任务已取消或租约失效。');
    const snapshot=aiParse(row.local_snapshot_json);
    // Recheck ownership on every input and completion, including deletion during generation.
    const ids=aiParse(row.garment_ids,[]);
    const garments=row.kind==='advice'?await aiRows(db,'SELECT * FROM garments WHERE user_id=?',userId):await aiOwnedGarments(db,userId,ids);
    if(match[2].startsWith('input/')&&request.method==='GET'){
      const image=snapshot.images?.[Number(match[2].split('/')[1])],object=image&&await env.BUCKET.get(image.key);
      if(!object)throw new AIError(404,'原始图片已删除。');
      return new Response(object.body,{headers:{'Content-Type':image.mime,'Cache-Control':'private, no-store'}});
    }
    if(match[2]==='progress'&&request.method==='POST'){
      const input=await aiReadJSON(request);if(typeof input.stage!=='string'||input.stage.length>120)throw new AIError(400,'阶段无效。');
      await db.prepare("UPDATE ai_jobs SET stage=?,updated_at=?,lease_until=? WHERE id=? AND status='processing' AND lease_token=?").bind(input.stage,now(),Date.now()+600000,row.id,row.lease_token).run();return aiJSON({ok:true});
    }
    if(match[2]==='fail'&&request.method==='POST'){
      await aiReadJSON(request);await db.prepare("UPDATE ai_jobs SET status='failed',stage='本机处理失败',error='本机模型未完成处理，请检查本机服务日志后重新提交。',lease_token=NULL,lease_until=NULL,updated_at=? WHERE id=? AND status='processing' AND lease_token=?").bind(now(),row.id,row.lease_token).run();await aiReleaseInput(env,row);return aiJSON({ok:true});
    }
    if(match[2]==='complete'&&request.method==='POST'){
      let result,key=null;
      if(['analyze','advice'].includes(row.kind)){
        const input=await aiReadJSON(request);
        if(row.kind==='analyze'){
          const source=snapshot.context.productAnalysis;
          result=source?validateProductAnalysis(input,source):validateAIAnalysis(input);
        }else result={...validateAIAdvice(input,garments,snapshot.context.weather),weather:snapshot.context.weather,preferences:snapshot.context.preferences};
      }else{
        const bytes=await aiBody(request,8*1024*1024);if(!aiImage(bytes,'image/png'))throw new AIError(422,'本机输出不是有效 PNG。');
        const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(bytes.length<33||!view.getUint32(16)||!view.getUint32(20)||view.getUint32(16)*view.getUint32(20)>2000000||new TextDecoder().decode(bytes.slice(12,16))!=='IHDR')throw new AIError(422,'图片尺寸无效。');
        if(row.kind==='cutout'&&!await hasAITransparency(bytes))throw new AIError(422,'抠图没有有效透明通道。');
        if(row.kind==='tryon'&&garments.some(g=>g.status!=='可穿'))throw new AIError(409,'所选衣物已不可穿。');
        key=`ai-results/${row.id}/${crypto.randomUUID()}.png`;await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'image/png'}});
        result={label:row.kind==='cutout'?'本机分割生成的透明背景衣物图，请核对边缘后采用。':'本机 AI 生成的二维试衣预览，不能用于判断尺码或真实合身程度。'};
      }
      try{const changed=await db.prepare("UPDATE ai_jobs SET status='succeeded',stage='结果已保存',result_key=?,result_json=?,error=NULL,lease_token=NULL,lease_until=NULL,local_snapshot_json=NULL,updated_at=? WHERE id=? AND user_id=? AND status='processing' AND lease_token=? AND lease_until>?").bind(key,JSON.stringify(result),now(),row.id,userId,row.lease_token,Date.now()).run();if(!changed.meta.changes)throw new AIError(409,'任务已取消，结果未写回。')}catch(error){if(key)await env.BUCKET.delete(key);throw error}
      await aiReleaseInput(env,row);return aiJSON({ok:true});
    }
    throw new AIError(405,'请求方法无效。');
  }catch(error){if(error instanceof AIError)return aiJSON({error:error.message,code:error.code},error.status);throw error}
}
