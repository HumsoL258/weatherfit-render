const insightCategories=['上装','下装','套装','外套','鞋履'];
const insightSceneStyles={'正式会面':'经典质感','户外运动':'活力休闲'};

export function warmthForTemperature(temperature){
  return temperature<8?4:temperature<16?3:temperature<24?2:1;
}

function insightLayers({coat}){
  return coat?['外套','鞋履']:['鞋履'];
}

function insightGroups(requirement){
  const layers=insightLayers(requirement);
  return [['套装',...layers],['上装','下装',...layers]];
}

function insightMatches(garment,requirement){
  const target=garment.category==='外套'?Math.min(4,requirement.warmth+1):requirement.warmth;
  const style=insightSceneStyles[requirement.scene];
  return Math.abs(garment.warmth-target)<=1&&(!style||garment.style==='百搭'||garment.style===style);
}

function insightWardrobe(garments){
  return garments.filter(garment=>garment.status==='可穿'&&insightCategories.includes(garment.category));
}

function insightChoices(garments,requirement){
  const choices=Object.fromEntries(insightCategories.map(category=>[category,[]]));
  for(const garment of garments){
    if(insightMatches(garment,requirement))choices[garment.category].push(garment);
  }
  return choices;
}

function insightMissing(groups,choices){
  return groups.map(group=>group.filter(category=>!choices[category].length)).sort((a,b)=>a.length-b.length)[0];
}

function coverageOptions(garments,category,events,required){
  const covers=new Map();
  for(const garment of garments){
    if(garment.category!==category)continue;
    let mask=0n;
    for(const event of events){
      if((event.bit&required)&&insightMatches(garment,event.requirement))mask|=event.bit;
    }
    if(mask&&!covers.has(mask))covers.set(mask,garment.id);
  }
  // A piece that covers a strict superset can replace a narrower piece of the same category.
  const masks=[...covers.keys()];
  const options=new Map([[0n,[]]]);
  for(const mask of masks){
    if(masks.some(other=>other!==mask&&(other&mask)===mask))continue;
    for(const [covered,items] of [...options]){
      const next=covered|mask;
      if(!options.has(next)||options.get(next).length>items.length+1)options.set(next,[...items,covers.get(mask)]);
    }
  }
  return options;
}

function minimumTorso(garments,events,required){
  const sets=coverageOptions(garments,'套装',events,required);
  const tops=coverageOptions(garments,'上装',events,required);
  const bottoms=coverageOptions(garments,'下装',events,required);
  const dressOptions=[...sets].sort((a,b)=>a[1].length-b[1].length);
  const separates=new Map();
  for(const [topMask,topItems] of tops){
    for(const [bottomMask,bottomItems] of bottoms){
      const covered=topMask&bottomMask;
      if(!separates.has(covered)||separates.get(covered).length>topItems.length+bottomItems.length){
        separates.set(covered,[...topItems,...bottomItems]);
      }
    }
  }
  let best=null;
  for(const [covered,items] of separates){
    if(best&&items.length>=best.length)continue;
    const remaining=required^covered;
    const match=dressOptions.find(([mask])=>(mask&remaining)===remaining);
    if(match&&(!best||items.length+match[1].length<best.length))best=[...items,...match[1]];
  }
  return best||[];
}

export function planPacking(garments,scheduled,sensitivity=0){
  const wardrobe=insightWardrobe(garments).sort((a,b)=>a.id.localeCompare(b.id));
  const coverable=[];
  const events=scheduled.map(event=>{
    const summary={id:event.id,date:event.date,start:event.start,end:event.end,title:event.title,scene:event.scene,forecast:event.forecast,items:[],missing:[]};
    if(!event.forecast)return {...summary,status:'forecast_missing'};
    const temperature=event.forecast.lowFeels+sensitivity*2;
    const requirement={warmth:warmthForTemperature(temperature),coat:temperature<21,scene:event.scene};
    const groups=insightGroups(requirement);
    const missing=insightMissing(groups,insightChoices(wardrobe,requirement));
    if(missing.length)return {...summary,status:'wardrobe_gap',missing};
    coverable.push({summary,requirement,groups,bit:1n<<BigInt(coverable.length)});
    return summary;
  });
  const all=coverable.reduce((mask,event)=>mask|event.bit,0n);
  const cold=coverable.reduce((mask,event)=>event.requirement.coat?mask|event.bit:mask,0n);
  const ids=[
    ...minimumTorso(wardrobe,coverable,all),
    ...coverageOptions(wardrobe,'外套',coverable,cold).get(cold),
    ...coverageOptions(wardrobe,'鞋履',coverable,all).get(all)
  ];
  const selected=ids.map(id=>wardrobe.find(garment=>garment.id===id));
  for(const event of coverable){
    const choices=insightChoices(selected,event.requirement);
    const group=event.groups.find(roles=>roles.every(role=>choices[role].length));
    event.summary.items=group.map(role=>choices[role][0].id);
    event.summary.status='covered';
  }
  return {
    events,
    covered:coverable.length,
    separateCount:coverable.reduce((count,event)=>count+event.summary.items.length,0),
    items:selected.map(garment=>({...garment,uses:events.filter(event=>event.items.includes(garment.id)).length})),
    rain:events.some(event=>event.forecast?.rain)
  };
}

function insightCount(groups,choices){
  return groups.reduce((total,roles)=>total+roles.reduce((count,role)=>count*choices[role].length,1),0);
}

export function measurePurchase(garments,candidate,scene){
  const wardrobe=insightWardrobe(garments).filter(garment=>garment.id!==candidate.id);
  const coat=candidate.category==='外套';
  const requirement={scene,coat:coat||candidate.warmth>=3,warmth:coat?Math.max(1,candidate.warmth-1):candidate.warmth};
  const choices=insightChoices(wardrobe,requirement);
  const allGroups=insightGroups(requirement);
  const groups=allGroups.filter(group=>group.includes(candidate.category));
  const suitable=insightMatches(candidate,requirement);
  const anchored={...choices,[candidate.category]:suitable?[candidate]:[]};
  const count=insightCount(groups,anchored);
  const samples=[];
  for(const group of groups){
    if(group.some(role=>!anchored[role].length))continue;
    function addSample(roleIndex,items){
      if(samples.length>=4)return;
      if(roleIndex===group.length){samples.push(items);return;}
      for(const garment of anchored[group[roleIndex]]){
        addSample(roleIndex+1,[...items,{id:garment.id,name:garment.name,category:garment.category,candidate:garment===candidate}]);
        if(samples.length>=4)break;
      }
    }
    addSample(0,[]);
  }
  const similarity=garment=>Number(garment.color.trim()===candidate.color.trim())*4+Number(garment.style===candidate.style)*2-Math.abs(garment.warmth-candidate.warmth);
  const alternatives=wardrobe.filter(garment=>garment.category===candidate.category&&Math.abs(garment.warmth-candidate.warmth)<=1)
    .sort((a,b)=>similarity(b)-similarity(a)||a.id.localeCompare(b.id)).slice(0,3)
    .map(({id,name,color,warmth,style})=>({id,name,color,warmth,style}));
  return {candidate:{name:candidate.name,category:candidate.category},scene,warmth:requirement.warmth,coat:requirement.coat,
    count,before:insightCount(allGroups,choices),samples,alternatives,suitable,missing:suitable?insightMissing(groups,anchored):[]};
}
