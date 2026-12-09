import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
const sql=readFileSync('db/schema.sql','utf8');
const target='drizzle/0000_cloud_wardrobe.sql';
mkdirSync('drizzle/meta',{recursive:true});
if(existsSync(target)&&readFileSync(target,'utf8')!==sql)throw new Error('Existing migrations are immutable. Add a new schema-only migration instead.');
if(!existsSync(target))writeFileSync(target,sql);
const journal={version:'7',dialect:'sqlite',entries:[{idx:0,version:'6',when:1795089600000,tag:'0000_cloud_wardrobe',breakpoints:true}]};
if(!existsSync('drizzle/meta/_journal.json'))writeFileSync('drizzle/meta/_journal.json',JSON.stringify(journal,null,2)+'\n');
console.log('Versioned schema-only migration ready.');
