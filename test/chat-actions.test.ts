import test from 'node:test';
import assert from 'node:assert/strict';
import type {Plugin} from '@opencode/plugin/tui';
import {createChatActions} from '../src/chat-actions.ts';
import type {Session} from '../src/model.ts';

function fixture(){
 const chat:Session={id:'a',projectID:'p',title:'Anterior',location:{directory:'C:/other-project'},time:{updated:1}};
 const next:Session={...chat,id:'b',title:'Otro',time:{updated:2}};
 const state={sessions:[chat,next]};const calls:any[]=[],toasts:any[]=[],routes:any[]=[],closed:string[]=[];
 let prompt:string|undefined='Nuevo',confirmation:boolean|undefined=true,choice:string|undefined;
 let route:any={type:'session',sessionID:'a'},tabs=false,disposed=false,fail=false;
 let active:Record<string,unknown>={},checks=0,onConfirm=()=>{};
 const context={client:{session:{update:async(...args:any[])=>{if(fail)throw new Error('sin conexión');calls.push(['update',...args]);},remove:async(...args:any[])=>{if(fail)throw new Error('sin conexión');calls.push(['remove',...args]);},active:async()=>{checks++;return active;}}},data:{session:{family:()=>['a','child']}},ui:{dialog:{prompt:async()=>prompt,confirm:async()=>{onConfirm();return confirmation;},select:async()=>choice},toast:{show:(value:any)=>toasts.push(value)},tabs:{enabled:()=>tabs,close:(id:string)=>{closed.push(id);return true;},focus:(id:string)=>{route={type:'session',sessionID:id};routes.push(route);return true;}},router:{current:()=>route,navigate:(value:any)=>{route=value;routes.push(value);}}}};
 let refreshes=0;
 const actions=createChatActions(context as unknown as Plugin.Context,{state,refresh:async()=>{refreshes++;},disposed:()=>disposed,changed:()=>{},report:error=>toasts.push(error)});
 return {chat,next,state,calls,toasts,routes,closed,actions,checks:()=>checks,refreshes:()=>refreshes,
 prompt:(value:string|undefined)=>{prompt=value;},confirm:(value:boolean|undefined)=>{confirmation=value;},choice:(value:string|undefined)=>{choice=value;},
 active:(value:Record<string,unknown>)=>{active=value;},onConfirm:(callback:()=>void)=>{onConfirm=callback;},route:(value:any)=>{route=value;},tabs:()=>{tabs=true;},dispose:()=>{disposed=true;},fail:()=>{fail=true;}};
}
test('renames the real chat in its own project, then refreshes',async()=>{
 const f=fixture();f.prompt('  Nuevo\n título ');await f.actions.renameSession(f.chat);
 assert.deepEqual(f.calls,[['update',{sessionID:'a',title:'Nuevo título'},{headers:{"x-opencode-directory":encodeURIComponent(f.chat.location.directory)}}]]);
 assert.equal(f.state.sessions[0].title,'Nuevo título');assert.equal(f.refreshes(),1);
});
test('cancelled, empty, long and unchanged titles never write',async()=>{
 for(const value of [undefined,'  ','x'.repeat(201),'Anterior']){const f=fixture();f.prompt(value);await f.actions.renameSession(f.chat);assert.equal(f.calls.length,0);}
});
test('deletion requires confirmation and preserves the chat on cancel',async()=>{
 const f=fixture();f.confirm(false);await f.actions.deleteSession(f.chat);assert.equal(f.calls.length,0);assert.equal(f.state.sessions.length,2);assert.equal(f.routes.length,0);
});
test('removes the active chat through OpenCode and opens another from that project',async()=>{
 const f=fixture();await f.actions.deleteSession(f.chat);
 assert.deepEqual(f.calls,[['remove',{sessionID:'a'},{headers:{"x-opencode-directory":encodeURIComponent(f.chat.location.directory)}}]]);assert.deepEqual(f.routes,[{type:'session',sessionID:'b'}]);assert.equal(f.state.sessions.length,1);assert.equal(f.checks(),2);assert.equal(f.refreshes(),1);
});
test('last chat returns home; removing a background chat preserves the current view',async()=>{
 const f=fixture();f.state.sessions=[f.chat];await f.actions.deleteSession(f.chat);assert.deepEqual(f.routes,[{type:'home'}]);
 const g=fixture();g.route({type:'session',sessionID:'b'});g.tabs();await g.actions.deleteSession(g.chat);assert.deepEqual(g.closed,['a']);assert.equal(g.routes.length,0);
});
test('active tabs close and the remaining chat receives focus',async()=>{
 const f=fixture();f.tabs();await f.actions.deleteSession(f.chat);assert.deepEqual(f.closed,['a']);assert.deepEqual(f.routes,[{type:'session',sessionID:'b'}]);
});
test('running sessions or descendants block deletion, including a start during confirmation',async()=>{
 for(const id of ['a','child']){const f=fixture();f.active({[id]:{type:'running'}});await f.actions.deleteSession(f.chat);assert.equal(f.calls.length,0);assert.equal(f.toasts.length,1);}
 const f=fixture();f.onConfirm(()=>f.active({a:{type:'running'}}));await f.actions.deleteSession(f.chat);assert.equal(f.calls.length,0);
});
test('server failures preserve title, list, tabs and current route',async()=>{
 const f=fixture();f.fail();await f.actions.renameSession(f.chat);await f.actions.deleteSession(f.chat);assert.equal(f.toasts.length,2);assert.equal(f.state.sessions[0].title,'Anterior');assert.equal(f.state.sessions.length,2);assert.equal(f.routes.length,0);assert.equal(f.closed.length,0);
});
test('menu dispatches only its chosen action and disposed UI cannot write',async()=>{
 const f=fixture();f.choice('rename');await f.actions.sessionActions(f.chat);assert.equal(f.calls[0][0],'update');
 const g=fixture();g.choice('delete');g.confirm(false);await g.actions.sessionActions(g.chat);assert.equal(g.calls.length,0);g.dispose();await g.actions.renameSession(g.chat);await g.actions.deleteSession(g.chat);assert.equal(g.calls.length,0);
});
