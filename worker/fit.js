import {ModelingError,modelingJSON,modelingParse,modelingOwned,modelingPublic,modelingRemove,modelingExpire,modelingImageCopy} from './modeling.js';
export const FIT_FIELDS={height:['身高',100,230],chest:['胸围',40,200],waist:['腰围',35,220],hip:['臀围',40,220],shoulder:['肩宽',20,70],inseam:['内侧腿长',30,120]};
const fitBodyMeasures=(rows,model=false)=>rows.map(([key,label,min,max,hint])=>({key,label,min,max,hint,unit:'cm',model}));
const fitBodyGroups=[
  {key:'core',label:'核心尺寸',fields:fitBodyMeasures([
    ...Object.entries(FIT_FIELDS).map(([key,field])=>[key,...field,({
      chest:'绕胸部最丰满处水平一周',waist:'使用同一测点，可在下方记录腰围位置',
      hip:'绕臀部最丰满处水平一周',shoulder:'两侧肩点之间的宽度',inseam:'裆点沿腿内侧垂直量至脚底，可选'
    })[key]])
  ],true)},
  {key:'torso',label:'躯干围度与长度',fields:[
    ...fitBodyMeasures([
      ['upperChest','上胸围',35,210,'从腋下上方绕胸背一周'],
      ['underbust','下胸围',35,200,'在胸部下缘水平量一周'],
      ['abdomen','腹围',35,230,'肚脐水平处量一周'],
      ['neck','颈围',15,85],['hipWidth','臀宽',15,95,'在臀部最宽处测左右直线距离'],
      ['backLength','后背长',15,90,'后颈点到腰线。已填写腰线高度时，模型优先采用腰线高度'],
      ['outseam','腰线高度／外长',40,180,'腰线到脚底的垂直距离']
    ],true),
    {key:'waistLevel',label:'腰围测点',options:['自然腰最细处','肚脐上方 1 cm','肚脐水平','其他固定测点']},
    ...fitBodyMeasures([
      ['shoulderGirth','肩围',40,240],['frontChestWidth','前胸宽',10,90],['backWidth','后背宽',10,90],
      ['sittingHeight','坐高',40,150],['torsoLength','躯干长',20,130],['frontLength','前长',15,100]
    ])
  ]},
  {key:'limbs',label:'四肢、头部与足部',fields:[
    ...fitBodyMeasures([
      ['armLength','臂长',20,100,'肩点到腕点'],['legLength','腿长',40,150,'臀部最丰满处水平线到脚底的垂直距离'],
      ['upperArm','上臂围',8,100],['elbow','肘围',8,75],['forearm','前臂围',8,80],['wrist','腕围',7,55],
      ['thigh','大腿围',15,140],['knee','膝围',12,90],['calf','小腿围',12,100],['ankle','踝围',10,75],
      ['headCircumference','头围',31,85],['footLength','脚长',12,42],['footWidth','脚宽',4,22]
    ],true),
    ...fitBodyMeasures([
      ['upperLimbLength','上肢长（肩点至指尖）',25,120],['headHeight','头高（头顶至下巴）',10,40],
      ['instep','脚背围',12,60]
    ])
  ]},
  {key:'sides',label:'左右分开测量',hint:'个别侧有实测值时，模型优先使用该侧的数值。',fields:fitBodyMeasures([
    ['leftUpperArm','左上臂围',8,100],['rightUpperArm','右上臂围',8,100],
    ['leftThigh','左大腿围',15,140],['rightThigh','右大腿围',15,140],
    ['leftCalf','左小腿围',12,100],['rightCalf','右小腿围',12,100]
  ],true)},
  {key:'profile',label:'基础记录',hint:'以下资料用于个人记录和比例计算。',fields:[
    {key:'weight',label:'体重',min:15,max:400,unit:'kg'},
    {key:'age',label:'年龄',min:1,max:130,step:1,unit:'岁'},
    {key:'sex',label:'性别',options:['女','男','其他']},
    {key:'shoeSize',label:'鞋码',limit:24,hint:'可写尺码体系，例如 CN 245 或 EU 39'},
    {key:'usualSize',label:'常穿服装尺码',limit:36}
  ]},
  {key:'tailoring',label:'定制与常穿尺寸',hint:'这些尺寸供记录和量体核对。三维穿衣的衣长、袖长和裤长沿用选中的成衣尺码表。',fields:[
    {key:'shoulderSlope',label:'肩斜角',min:0,max:65,unit:'°'},
    ...fitBodyMeasures([
      ['bustDistance','胸距',5,65],['shoulderToBust','肩颈点到胸点',5,75],
      ['bustToWaist','胸点到腰线',5,60],['bustHeight','胸点离地高度',45,200],
      ['collar','领围',15,100],['armhole','袖窿围',15,110],['sleeveLength','常穿袖长',10,110],
      ['pantsLength','常穿裤长',20,170],['rise','立裆／直裆',8,65],['crotchWidth','横裆',5,70],
      ['pantsOpening','裤口围',12,120],['skirtLength','常穿裙长',10,160],['garmentLength','常穿衣长',15,170],
      ['shoulderNeckHeight','肩颈点离地高度',50,220]
    ])
  ]},
  {key:'composition',label:'体成分记录',hint:'可录入体测仪读数，供个人留档。',fields:[
    {key:'bodyFat',label:'体脂率',min:0,max:100,unit:'%'},
    {key:'waterPercent',label:'体水分率',min:0,max:100,unit:'%'},
    {key:'basalMetabolic',label:'基础代谢率',min:100,max:5000,unit:'kcal/天'},
    {key:'visceralFatLevel',label:'内脏脂肪等级',min:0,max:100,unit:''},
    ...[
      ['muscleMass','肌肉量',300],['skeletalMuscle','骨骼肌量',200],['boneMass','骨量',30],
      ['leftArmMuscle','左臂肌肉量',60],['rightArmMuscle','右臂肌肉量',60],
      ['leftLegMuscle','左腿肌肉量',90],['rightLegMuscle','右腿肌肉量',90]
    ].map(([key,label,max])=>({key,label,min:0,max,unit:'kg'}))
  ]}
];
const fitBodyFields=fitBodyGroups.flatMap(group=>group.fields);
export const FIT_TEMPLATES={shirt:{label:'上衣',fit:['chest','waist','shoulder'],mesh:['chest','shoulder','length']},coat:{label:'外套',fit:['chest','waist','shoulder'],mesh:['chest','shoulder','length']},trousers:{label:'长裤',fit:['waist','hip','inseam'],mesh:['waist','hip','length']},skirt:{label:'半裙',fit:['waist','hip'],mesh:['waist','hip','length']},dress:{label:'连衣裙',fit:['chest','waist','hip','shoulder'],mesh:['chest','waist','hip','shoulder','length']}};
export const FIT_EASE_DEFAULTS={chest:[4,12],waist:[2,8],hip:[4,12],shoulder:[-2,3],inseam:[-2,2]};
const fitMetricKeys=['chest','waist','hip','shoulder','length','sleeve','inseam'];
const fitRound=n=>Math.round(n*10)/10;
const fitRows=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results||[];
function fitNumber(value,min,max,label,optional=false,unit='cm',step=0.01){
  if(value==null||typeof value==='string'&&!value.trim()){
    if(optional)return null;
    throw new ModelingError(400,`请填写${label}。`);
  }
  const number=typeof value==='number'||typeof value==='string'&&/^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+))$/.test(value.trim())?Number(value):NaN;
  if(!Number.isFinite(number)||number<min||number>max||step===1&&!Number.isInteger(number)){
    const suffix=unit==='cm'?' 厘米':unit?` ${unit}`:'';
    throw new ModelingError(400,`${label}应为 ${min}–${max}${suffix}${step===1?'之间的整数':''}。`);
  }
  return Math.round(number*100)/100;
}
function fitRevision(v){if(!Number.isInteger(v)||v<0)throw new ModelingError(400,'尺寸版本无效，请重新读取后保存。');return v}
function fitBodyValue(value,field){
  const {label,min,max,unit,step,options,limit}=field;
  if(!options&&!limit)return fitNumber(value,min,max,label,true,unit,step);
  if(value==null||value==='')return null;
  if(typeof value!=='string')throw new ModelingError(400,`${label}格式无效。`);
  const text=value.trim();
  if(!text)return null;
  if(options&&!options.includes(text))throw new ModelingError(400,`请选择有效的${label}。`);
  if(limit&&(text.length>limit||/[\u0000-\u001f\u007f]/.test(text)))throw new ModelingError(400,`${label}请输入 ${limit} 字以内的文字。`);
  return text;
}
export function validateBodyMeasurements(input){
  if(!input||typeof input!=='object'||Array.isArray(input))throw new ModelingError(400,'人体尺寸格式无效。');
  const result=Object.fromEntries(fitBodyFields.map(field=>[field.key,fitBodyValue(input[field.key],field)]));
  const {height,inseam,legLength,outseam,backLength,armLength,hip,hipWidth,footLength,footWidth}=result;
  if(height&&inseam>height*.65)throw new ModelingError(400,'内侧腿长与身高不一致，请核对厘米单位。');
  if(height&&(legLength>height*.74||outseam>height*.78||armLength>height*.55))throw new ModelingError(400,'请核对与身高搭配的腿长、腰线高度或臂长（厘米）。');
  if(legLength&&inseam&&legLength<=inseam)throw new ModelingError(400,'腿长应大于内侧腿长，请核对两个测量起点。');
  const waistY=outseam||(height&&backLength?height*.86-backLength:null);
  if(waistY!=null&&(waistY<=Math.max(legLength||0,inseam||0)+(height||100)*.02||
    height&&(waistY<height*.34||waistY>height*.78))){
    throw new ModelingError(400,'腰线位置与腿长或身高不一致，请核对腰线高度、后背长和腿长。');
  }
  if(hip&&hipWidth&&hipWidth*2>=hip)throw new ModelingError(400,'臀围需大于臀宽的两倍，请核对整圈围度和直线宽度。');
  if(footLength&&footWidth&&footLength<=footWidth)throw new ModelingError(400,'脚长应大于脚宽，请核对厘米数。');
  result.tolerance=fitNumber(input.tolerance??1,0,5,'人体测量误差');
  result.ease={};
  for(const [key,defaults] of Object.entries(FIT_EASE_DEFAULTS)){
    const pair=input.ease?.[key]??defaults;
    if(!Array.isArray(pair)||pair.length!==2)throw new ModelingError(400,'参考余量需要上下限。');
    const min=fitNumber(pair[0],-10,50,'余量下限'),max=fitNumber(pair[1],-10,50,'余量上限');
    if(min>max)throw new ModelingError(400,'余量下限不能大于上限。');
    result.ease[key]=[min,max];
  }
  return result;
}
function fitBodyStatistics(body){
  if(!body)return [];
  const {height,weight,waist,hip,chest,hipWidth,headHeight,shoulder,outseam,wrist}=body;
  return [
    ['BMI',height&&weight?weight/(height/100)**2:null,'kg/m²'],
    ['腰臀比',waist&&hip?waist/hip:null,''],
    ['肩臀宽比',shoulder&&hipWidth?shoulder/hipWidth:null,''],
    ['上身／下身长度比',height&&outseam?(height-outseam)/outseam:null,''],
    ['身高／头高',height&&headHeight?height/headHeight:null,''],
    ['胸腰差',chest&&waist?chest-waist:null,'cm'],
    ['腰臀差',waist&&hip?waist-hip:null,'cm'],
    ['腕围／身高',wrist&&height?wrist/height*100:null,'%']
  ].filter(([,value])=>Number.isFinite(value)).map(([label,value,unit])=>({label,value:Math.round(value*100)/100,unit}));
}
function fitBodyGeometry(body){
  return Object.fromEntries(fitBodyFields.filter(field=>field.model&&Number.isFinite(body[field.key])).map(({key})=>[key,body[key]]));
}
export function validateSizeChart(input){if(!input||!FIT_TEMPLATES[input.template]||!['circumference','flat-width'].includes(input.basis)||!['unknown','nonstretch','stretch'].includes(input.fabric))throw new ModelingError(400,'请选择服装模板、成衣尺寸方式和弹性信息。');if(!Array.isArray(input.sizes)||!input.sizes.length||input.sizes.length>12)throw new ModelingError(400,'尺码表应包含 1–12 个尺码。');const seen=new Set();return {template:input.template,basis:input.basis,fabric:input.fabric,tolerance:fitNumber(input.tolerance??1,0,10,'衣物测量误差'),source:typeof input.source==='string'?input.source.trim().slice(0,200):'',sizes:input.sizes.map(row=>{if(!row||typeof row.label!=='string'||!row.label.trim()||row.label.trim().length>20)throw new ModelingError(400,'请填写 20 字以内的尺码名称。');const label=row.label.trim();if(seen.has(label))throw new ModelingError(400,'尺码名称不能重复。');seen.add(label);const values={};for(const key of fitMetricKeys)values[key]=fitNumber(row[key],key==='shoulder'?10:5,key==='length'?220:250,'衣物'+(FIT_FIELDS[key]?.[0]||{length:'衣长／裤长／裙长',sleeve:'袖长'}[key]),true);return {label,...values}})}}
export function normalizedSize(chart,row){const result={...row};if(chart.basis==='flat-width')for(const key of ['chest','waist','hip'])if(result[key]!==null)result[key]=fitRound(result[key]*2);return result}
export function evaluateFit(body,chart){const required=FIT_TEMPLATES[chart.template].fit,tolerance=body.tolerance+chart.tolerance*(chart.basis==='flat-width'?2:1);const sizes=chart.sizes.map(raw=>{const size=normalizedSize(chart,raw);let score=0;const dimensions=required.map(key=>{const name=FIT_FIELDS[key][0],value=body[key],garment=size[key],range=body.ease[key]||FIT_EASE_DEFAULTS[key];if(value===null||value===undefined||garment===null||garment===undefined)return {key,name,status:'missing',body:value??null,garment:garment??null,range};const delta=fitRound(garment-value),error=key==='shoulder'||key==='inseam'?body.tolerance+chart.tolerance:tolerance,low=fitRound(delta-error),high=fitRound(delta+error);let status=high<0&&['chest','waist','hip'].includes(key)?'smaller':high<range[0]?'below':low>range[1]?'above':low<range[0]||high>range[1]?'borderline':'within';if(chart.fabric==='stretch'&&delta<0&&['chest','waist','hip'].includes(key))status='stretch-unknown';score+=Math.abs(delta-(range[0]+range[1])/2)/Math.max(1,range[1]-range[0]);return {key,name,status,body:value,garment,delta,uncertainty:error,interval:[low,high],range}});const missing=dimensions.filter(d=>d.status==='missing').map(d=>d.name),status=missing.length?'insufficient':dimensions.some(d=>d.status==='smaller')?'smaller':dimensions.some(d=>d.status==='stretch-unknown')?'stretch-unknown':dimensions.every(d=>d.status==='within')?'within':dimensions.some(d=>d.status==='below'||d.status==='above')?'outside':'borderline';const meshMissing=FIT_TEMPLATES[chart.template].mesh.filter(key=>!Number.isFinite(size[key]));return {label:raw.label,size,status,dimensions,missing,meshMissing,score:fitRound(score)}});const candidates=sizes.filter(s=>s.status==='within').sort((a,b)=>a.score-b.score);return {method:'成衣尺寸减人体尺寸，与自定义参考余量及测量误差比较',units:'cm',sizes,recommendedSize:candidates[0]?.label||null,notes:['三维外观与尺寸计算分别进行，模板不会自动拉伸衣物来掩盖尺寸不足。','余量范围是可修改的参考偏好，不是品牌合身保证；测量误差已计入边界。','不模拟面料力学、动态姿势、内搭厚度或洗后缩水；弹性服装出现负余量时需要实穿。','肩宽按常规肩线比较，落肩或插肩款不能据此判断肩部合身。']}}
async function fitGarment(db,userId,id){if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw new ModelingError(400,'请选择有效衣物。');const g=await db.prepare("SELECT * FROM garments WHERE id=? AND user_id=? AND status!='删除中'").bind(id,userId).first();if(!g)throw new ModelingError(404,'衣物不存在或不属于当前账号。');if(g.category==='鞋履')throw new ModelingError(400,'当前三维穿衣与尺码比较支持服装，尚不支持鞋履。');return g}
function fitBodyPublic(row){
  const values=row?modelingParse(row.measurements_json):null;
  return {values,revision:row?.revision??0,updatedAt:row?.updated_at??null,groups:fitBodyGroups,statistics:fitBodyStatistics(values)};
}
function fitChartPublic(row){return row?{garmentId:row.garment_id,chart:modelingParse(row.chart_json),revision:row.revision,updatedAt:row.updated_at}:null}
async function fitContext(env,userId,id){const g=await fitGarment(env.DB,userId,id),b=await env.DB.prepare('SELECT * FROM body_measurements WHERE user_id=?').bind(userId).first(),c=await env.DB.prepare('SELECT * FROM garment_size_charts WHERE garment_id=? AND user_id=?').bind(id,userId).first();if(!b||!c)throw new ModelingError(409,'请先保存人体尺寸和这件衣物的尺码表。','FIT_DATA_REQUIRED');const body=modelingParse(b.measurements_json),chart=modelingParse(c.chart_json);return {g,b,c,body,chart,result:evaluateFit(body,chart)}}
function fitCheckRevisions(input,c){if(input.expectedBodyRevision!==undefined&&input.expectedBodyRevision!==c.b.revision||input.expectedChartRevision!==undefined&&input.expectedChartRevision!==c.c.revision)throw new ModelingError(409,'尺寸已在另一页面更新，请重新读取云端后核对再比较。','FIT_REVISION_CONFLICT')}
async function fitRemoveRelated(env,userId,garmentId=null){const rows=await fitRows(env.DB,'SELECT * FROM model_jobs WHERE user_id=?'+(garmentId?' AND garment_id=?':''),userId,...(garmentId?[garmentId]:[]));for(const row of rows)if(modelingParse(row.options_json).task==='measured-dressing-v1')await modelingRemove(env,userId,row.id)}
async function fitRequestBody(request,bodyJSON){const input=await bodyJSON(request);if(!input||typeof input!=='object'||Array.isArray(input))throw new ModelingError(400,'请求数据需要为对象。');return input}
export async function handleFit(request,env,{user,bodyJSON,limit}){const url=new URL(request.url);if(!url.pathname.startsWith('/api/fit/'))return null;const db=env.DB;try{
 if(url.pathname==='/api/fit/body'){
  if(request.method==='GET')return modelingJSON(fitBodyPublic(await db.prepare('SELECT * FROM body_measurements WHERE user_id=?').bind(user.id).first()));
  if(request.method==='PUT'){const input=await fitRequestBody(request,bodyJSON),values=validateBodyMeasurements(input.values),revision=fitRevision(input.expectedRevision),now=new Date().toISOString();const saved=await db.prepare('INSERT INTO body_measurements(user_id,measurements_json,revision,updated_at) SELECT ?,?,1,? WHERE ?=0 ON CONFLICT(user_id) DO UPDATE SET measurements_json=excluded.measurements_json,revision=body_measurements.revision+1,updated_at=excluded.updated_at WHERE body_measurements.revision=?').bind(user.id,JSON.stringify(values),now,revision,revision).run();if(!saved.meta.changes&&revision>0){const updated=await db.prepare('UPDATE body_measurements SET measurements_json=?,revision=revision+1,updated_at=? WHERE user_id=? AND revision=?').bind(JSON.stringify(values),now,user.id,revision).run();if(!updated.meta.changes)throw new ModelingError(409,'人体尺寸已在另一页面更新，请重新读取后保存。')}else if(!saved.meta.changes)throw new ModelingError(409,'人体尺寸已存在，请重新读取后保存。');return modelingJSON(fitBodyPublic(await db.prepare('SELECT * FROM body_measurements WHERE user_id=?').bind(user.id).first()))}
  if(request.method==='DELETE'){await db.prepare('DELETE FROM body_measurements WHERE user_id=?').bind(user.id).run();await fitRemoveRelated(env,user.id);return modelingJSON({ok:true})}
 }
 if(url.pathname==='/api/fit/charts'&&request.method==='GET')return modelingJSON({charts:(await fitRows(db,'SELECT * FROM garment_size_charts WHERE user_id=?',user.id)).map(fitChartPublic)});
 const chartMatch=url.pathname.match(/^\/api\/fit\/charts\/([a-f0-9-]{36})$/);if(chartMatch){await fitGarment(db,user.id,chartMatch[1]);if(request.method==='GET')return modelingJSON(fitChartPublic(await db.prepare('SELECT * FROM garment_size_charts WHERE garment_id=? AND user_id=?').bind(chartMatch[1],user.id).first()));if(request.method==='PUT'){const input=await fitRequestBody(request,bodyJSON),chart=validateSizeChart(input.chart),revision=fitRevision(input.expectedRevision),now=new Date().toISOString();let saved;if(revision===0)saved=await db.prepare('INSERT OR IGNORE INTO garment_size_charts(garment_id,user_id,chart_json,revision,updated_at) SELECT ?,?,?,1,? WHERE EXISTS(SELECT 1 FROM garments WHERE id=? AND user_id=? AND status!=?)').bind(chartMatch[1],user.id,JSON.stringify(chart),now,chartMatch[1],user.id,'删除中').run();else saved=await db.prepare('UPDATE garment_size_charts SET chart_json=?,revision=revision+1,updated_at=? WHERE garment_id=? AND user_id=? AND revision=?').bind(JSON.stringify(chart),now,chartMatch[1],user.id,revision).run();if(!saved.meta.changes)throw new ModelingError(409,'衣物尺码表已更新或衣物已删除，请重新读取后保存。');return modelingJSON(fitChartPublic(await db.prepare('SELECT * FROM garment_size_charts WHERE garment_id=? AND user_id=?').bind(chartMatch[1],user.id).first()))}if(request.method==='DELETE'){await db.prepare('DELETE FROM garment_size_charts WHERE garment_id=? AND user_id=?').bind(chartMatch[1],user.id).run();await fitRemoveRelated(env,user.id,chartMatch[1]);return modelingJSON({ok:true})}}
 if(url.pathname==='/api/fit/evaluate'&&request.method==='POST'){const input=await fitRequestBody(request,bodyJSON),c=await fitContext(env,user.id,input.garmentId);fitCheckRevisions(input,c);return modelingJSON({result:c.result,bodyRevision:c.b.revision,chartRevision:c.c.revision})}
 if(url.pathname==='/api/fit/jobs'&&request.method==='GET'){await modelingExpire(env,user.id);const rows=await fitRows(db,'SELECT * FROM model_jobs WHERE user_id=? ORDER BY created_at DESC LIMIT 30',user.id),body=await db.prepare('SELECT revision FROM body_measurements WHERE user_id=?').bind(user.id).first(),charts=await fitRows(db,'SELECT garment_id,revision FROM garment_size_charts WHERE user_id=?',user.id);return modelingJSON({jobs:rows.filter(row=>modelingParse(row.options_json).task==='measured-dressing-v1').map(row=>{const options=modelingParse(row.options_json);return {...modelingPublic(row),stale:body?.revision!==options.bodyRevision||charts.find(c=>c.garment_id===row.garment_id)?.revision!==options.chartRevision}})})}
 if(url.pathname==='/api/fit/jobs'&&request.method==='POST'){
  await limit(db,user.id,'model-create',10);const input=await fitRequestBody(request,bodyJSON);if(input.consent!==true||typeof input.requestKey!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(input.requestKey))throw new ModelingError(400,'请确认本次尺寸穿衣处理方式。');if(input.textureMode!==undefined&&!['color','photo'].includes(input.textureMode))throw new ModelingError(400,'衣物外观模式无效。');const old=await db.prepare('SELECT * FROM model_jobs WHERE user_id=? AND request_key=?').bind(user.id,input.requestKey).first();if(old){if(modelingParse(old.options_json).task!=='measured-dressing-v1')throw new ModelingError(409,'请求标识已用于其他任务。');return modelingJSON({job:modelingPublic(old)})}const c=await fitContext(env,user.id,input.garmentId),size=c.result.sizes.find(s=>s.label===input.sizeLabel);fitCheckRevisions(input,c);if(!size)throw new ModelingError(400,'所选尺码不存在。');const missing=['height','chest','waist','hip','shoulder'].filter(k=>!c.body[k]);if(missing.length||size.meshMissing.length)throw new ModelingError(409,'生成三维穿衣需要完整人体核心尺寸及所选尺码的成衣围度、肩宽和衣长等模板尺寸。','FIT_MESH_DATA_REQUIRED');
  await modelingExpire(env,user.id);const id=crypto.randomUUID(),key=`model-inputs/${id}`,now=new Date().toISOString(),bytes=await modelingImageCopy(env,c.g.image_key);const body=fitBodyGeometry(c.body);const measurementVersion=Object.keys(body).some(key=>!Object.hasOwn(FIT_FIELDS,key))?2:1;const options={measurementVersion,task:'measured-dressing-v1',textureMode:input.textureMode||'color',body,bodyRevision:c.b.revision,chartRevision:c.c.revision,template:c.chart.template,fabric:c.chart.fabric,size:size.size,sizeLabel:size.label,garmentName:c.g.name,color:c.g.color,fit:size,method:'尺寸驱动人体与衣物模板；不模拟面料力学',quality:'template'};await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:c.g.mime}});try{const created=await db.prepare("INSERT INTO model_jobs(id,user_id,kind,garment_id,title,status,input_key,input_mime,options_json,created_at,updated_at,request_key) SELECT ?,?,'avatar',?,?,'queued',?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM model_jobs WHERE user_id=?)<30 AND (SELECT COUNT(*) FROM model_jobs WHERE user_id=? AND status IN ('queued','running'))<5 AND EXISTS(SELECT 1 FROM body_measurements WHERE user_id=? AND revision=?) AND EXISTS(SELECT 1 FROM garment_size_charts WHERE garment_id=? AND user_id=? AND revision=?) AND EXISTS(SELECT 1 FROM garments WHERE id=? AND user_id=? AND status!='删除中')").bind(id,user.id,c.g.id,`${c.g.name} · ${size.label} 尺寸试穿`,key,c.g.mime,JSON.stringify(options),now,now,input.requestKey,user.id,user.id,user.id,c.b.revision,c.g.id,user.id,c.c.revision,c.g.id,user.id).run();if(!created.meta.changes)throw new ModelingError(409,'任务已满或尺寸数据发生变化，请刷新后重新提交。')}catch(error){await env.BUCKET.delete(key);const duplicate=await db.prepare('SELECT * FROM model_jobs WHERE user_id=? AND request_key=?').bind(user.id,input.requestKey).first();if(duplicate)return modelingJSON({job:modelingPublic(duplicate)});throw error}return modelingJSON({job:modelingPublic(await modelingOwned(db,user.id,id))},201);
 }
 throw new ModelingError(404,'尺寸试穿接口不存在。');
}catch(error){if(error instanceof ModelingError)return modelingJSON({error:error.message,code:error.code},error.status);throw error}}
