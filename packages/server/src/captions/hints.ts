import type {SpeechHints} from '@jetbridge/processing-protocol';

export function captionHints(title:string,names:Iterable<string>):SpeechHints{
 const clean=new Map<string,string>();
 for(const value of names){
  const name=value.normalize('NFKC').trim();
  if(name&&name.length<=80&&!/[\p{C}]/u.test(name)&&!name.includes('<|')&&!name.includes('|>')){
   const key=name.toLocaleLowerCase('en-US');
   if(!clean.has(key))clean.set(key,name);
  }
  if(clean.size===20)break;
 }
 return {title, names:[...clean.values()],vocabulary_version:'frappe-v1'};
}
