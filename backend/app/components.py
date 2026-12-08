"""Export named, typed React primitives shared by all reconstructed instances."""
import json

from .semantics import structure


def componentize(layout,files,tailwind):
    declarations='''import type {MouseEventHandler} from 'react';
export type ReconstructedElementData = {id:string;type:string;text?:string;src?:string;placeholder?:string};
export type ElementProps = {element:ReconstructedElementData;className?:string};
export function ReconstructedButton({element,className,onClick}:ElementProps & {onClick?:MouseEventHandler<HTMLButtonElement>}) {return <button id={element.id} className={className} type="button" onClick={onClick}>{element.text??''}</button>;}
export function ReconstructedInput({element,className}:ElementProps) {return <input id={element.id} className={className} placeholder={element.placeholder} aria-label={element.placeholder||element.text||'Input'} autoComplete="off"/>;}
export type TextTag = 'h1'|'h2'|'h3'|'p'|'a'|'div';
export function ReconstructedText({element,className,tag='div'}:ElementProps & {tag?:TextTag}) {if(tag==='a')return <a id={element.id} className={className} href="#">{element.text??''}</a>;const Tag=tag;return <Tag id={element.id} className={className}>{element.text??''}</Tag>;}
export function ReconstructedImage({element,className}:ElementProps) {return <img id={element.id} className={className} src={element.src} alt={element.text||''}/>;}
export function ReconstructedCard({element,className}:ElementProps) {return <div id={element.id} className={className} aria-hidden="true"/>;}
export function ReconstructedElement(props:ElementProps & {tag?:TextTag}) {switch(props.element.type){case 'button':return <ReconstructedButton {...props}/>;case 'input':return <ReconstructedInput {...props}/>;case 'text':return <ReconstructedText {...props}/>;case 'image':return <ReconstructedImage {...props}/>;default:return <ReconstructedCard {...props}/>;}}
'''
    files['src/components.tsx']=declarations
    tags, nodes = structure(layout)
    files['src/structure.json']=json.dumps({'tags':tags,'nodes':nodes},indent=1)
    imports='import layout from "./layout.json";\nimport structure from "./structure.json";\nimport {ReconstructedElement,type TextTag} from "./components";\n'
    if tailwind:
        imports+='import {elementClasses,pageClasses} from "./classes";\n'
    render='<ReconstructedElement key={id} element={byId[id]} tag={tags[id]}'+(' className={elementClasses[id]}' if tailwind else '')+'/>'
    page='"page "+pageClasses' if tailwind else '"page"'
    files['src/App.tsx']=imports+'''type Node={id?:string;group?:string;items?:string[][]};
const byId=Object.fromEntries(layout.elements.map(element=>[element.id,element]));
const tags=structure.tags as Record<string,TextTag>;
// Elements keep their absolute positions; <nav>, <ul> and <li> only add meaning (display: contents).
function Item({id}:{id:string}){return '''+render+''';}
export default function App(){return <main className={'''+page+'''}>{(structure.nodes as Node[]).map((node,i)=>{
  if(node.id)return <Item key={node.id} id={node.id}/>;
  const list=<ul className="sw-group">{node.items!.map((ids,j)=><li key={j}>{ids.map(id=><Item key={id} id={id}/>)}</li>)}</ul>;
  return node.group==='nav'?<nav key={i} className="sw-group" aria-label="Main">{list}</nav>:<div key={i} className="sw-group">{list}</div>;
})}</main>;}
'''
    files['README.md']+='\n## Reusable components\nNamed typed Button, Input, Text, Image and Card primitives live in src/components.tsx. ReconstructedButton accepts onClick. These are reusable primitives, not inferred business logic or automatically discovered composite card templates.\n\n'+'The layout preserves the source viewport.\n'
