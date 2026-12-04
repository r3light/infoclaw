import { Client, GatewayIntentBits, REST, Routes, SlashCommandBuilder } from 'discord.js';
import { Database } from 'bun:sqlite';

const token = process.env.DISCORD_TOKEN;
const guildId = process.env.GUILD_ID;
if (!token || !guildId) throw new Error('Set DISCORD_TOKEN and GUILD_ID.');
const docs = Bun.file(new URL('./public/index.html', import.meta.url));
const db = new Database('infoclaw.sqlite');
db.run("CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, kv TEXT NOT NULL DEFAULT '{}')");
const stored = db.query('SELECT kv FROM users WHERE id = ?');
const enrolled = (id: string) => stored.get(id) as {kv:string}|null;
const client = new Client({intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildPresences]});
const command = new SlashCommandBuilder().setName('claw').setDescription('Manage your public InfoClaw presence')
  .addSubcommand(s=>s.setName('join').setDescription('Opt in to sharing your public presence'))
  .addSubcommand(s=>s.setName('leave').setDescription('Delete your public InfoClaw profile'))
  .addSubcommand(s=>s.setName('set').setDescription('Set public metadata')
    .addStringOption(o=>o.setName('key').setDescription('Key').setRequired(true).setMaxLength(64))
    .addStringOption(o=>o.setName('value').setDescription('Value').setRequired(true).setMaxLength(512)));
const sockets = new Set<any>();
function snapshot(id:string) {
  const record=enrolled(id), member=client.guilds.cache.get(guildId!)?.members.cache.get(id);
  if(!record || !member) return null;
  const presence=member.presence;
  const activities=(presence?.activities??[]).map(a=>({
    name:a.name,type:a.type,details:a.details,state:a.state,application_id:a.applicationId,
    timestamps:a.timestamps ? {start:a.timestamps.start?.getTime(),end:a.timestamps.end?.getTime()} : null,
    assets:a.assets ? {large_image:a.assets.largeImage,large_text:a.assets.largeText,small_image:a.assets.smallImage,small_text:a.assets.smallText} : null,
    emoji:a.emoji?.toJSON()
  }));
  const spotify=presence?.activities.find(a=>a.name==='Spotify' && a.type===2);
  return {
    discord_user:{id,username:member.user.username,global_name:member.user.globalName,display_name:member.displayName,avatar:member.user.avatar,avatar_url:member.user.displayAvatarURL(),public_flags:member.user.flags?.bitfield??null,bot:member.user.bot},
    discord_status:presence?.status??'offline',
    active_on_discord_desktop:!!presence?.clientStatus?.desktop,
    active_on_discord_mobile:!!presence?.clientStatus?.mobile,
    active_on_discord_web:!!presence?.clientStatus?.web,
    activities,listening_to_spotify:!!spotify,
    spotify:spotify ? {song:spotify.details,artist:spotify.state,album:spotify.assets?.largeText,track_id:spotify.syncId,album_art_url:spotify.assets?.largeImage?.startsWith('spotify:')?'https://i.scdn.co/image/'+spotify.assets.largeImage.slice(8):null,timestamps:{start:spotify.timestamps?.start?.getTime(),end:spotify.timestamps?.end?.getTime()}} : null,
    kv:JSON.parse(record.kv)
  };
}
function publish(id:string) {
  const payload=JSON.stringify({op:0,t:'PRESENCE_UPDATE',d:snapshot(id)});
  for(const ws of sockets) if(ws.data.id===id) ws.send(payload);
}
client.on('presenceUpdate',(_,p)=>{if(p.guild?.id===guildId && enrolled(p.userId)) publish(p.userId)});
client.on('guildMemberUpdate',(_,m)=>{if(m.guild.id===guildId && enrolled(m.id)) publish(m.id)});
client.on('guildMemberRemove',m=>{
  if(m.guild.id!==guildId) return;
  db.run('DELETE FROM users WHERE id=?',[m.id]);
  publish(m.id);
});
client.on('interactionCreate',async i=>{
  if(!i.isChatInputCommand() || i.commandName!=='claw' || i.guildId!==guildId) return;
  const id=i.user.id, sub=i.options.getSubcommand();
  try {
    if(sub==='join') {
      db.run('INSERT OR IGNORE INTO users(id) VALUES(?)',[id]);
      await i.reply({content:'🦀 Your presence is now public. Use /claw leave to opt out.',ephemeral:true});
    } else if(sub==='leave') {
      db.run('DELETE FROM users WHERE id=?',[id]);
      await i.reply({content:'Your InfoClaw data was deleted.',ephemeral:true});
    } else {
      const r=enrolled(id);
      if(!r) {await i.reply({content:'Run /claw join first.',ephemeral:true});return;}
      const kv=JSON.parse(r.kv);
      const key=i.options.getString('key',true);
      if(['__proto__','constructor','prototype'].includes(key) || (Object.keys(kv).length>=32 && !Object.hasOwn(kv,key))) {
        await i.reply({content:'Invalid key or 32-key limit reached.',ephemeral:true});return;
      }
      kv[key]=i.options.getString('value',true);
      db.run('UPDATE users SET kv=? WHERE id=?',[JSON.stringify(kv),id]);
      await i.reply({content:'🦀 Public value saved.',ephemeral:true});
    }
    publish(id);
  } catch(error) {console.error('Command error',error);if(!i.replied) await i.reply({content:'Something went wrong.',ephemeral:true});}
});
client.once('ready',async()=>{
  await new REST({version:'10'}).setToken(token!).put(Routes.applicationGuildCommands(client.user!.id,guildId!),{body:[command.toJSON()]});
  const guild=await client.guilds.fetch(guildId!);
  for(const r of db.query('SELECT id FROM users').all() as {id:string}[]) {
    try {await guild.members.fetch(r.id);}catch {}
  }
  console.log('🦀 InfoClaw ready');
});
const headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'};
Bun.serve<{id:string}>({
  hostname:process.env.HOST||'0.0.0.0',port:Number(process.env.SERVER_PORT||process.env.PORT||3000),
  fetch(req,server){
    const url=new URL(req.url);
    if(req.method!=='GET') return new Response('Method not allowed',{status:405});
    if(url.pathname==='/') return new Response(docs,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'public, max-age=300'}});
    if(url.pathname==='/health') return Response.json({ready:client.isReady()},{headers});
    if(url.pathname==='/socket'){
      const id=url.searchParams.get('user_id')??'';
      if(!/^\d{17,20}$/.test(id)||!enrolled(id)) return new Response('Not found',{status:404});
      if(sockets.size>=500) return new Response('Busy',{status:503});
      if(server.upgrade(req,{data:{id}})) return;
      return new Response('Upgrade required',{status:426});
    }
    const match=url.pathname.match(/^\/v1\/users\/(\d{17,20})$/);
    if(match){
      if(!client.isReady()) return Response.json({success:false,error:{code:'NOT_READY'}},{status:503,headers});
      const data=snapshot(match[1]);
      return Response.json(data?{success:true,data}:{success:false,error:{code:'USER_NOT_FOUND',message:'User unavailable or not opted in'}},{status:data?200:404,headers});
    }
    return Response.json({success:false,error:{code:'NOT_FOUND'}},{status:404,headers});
  },
  websocket:{
    open(ws){sockets.add(ws);ws.send(JSON.stringify({op:0,t:'INIT_STATE',d:snapshot(ws.data.id)}));},
    message(ws,msg){if(String(msg)==='ping') ws.send('pong');},
    close(ws){sockets.delete(ws);},
    maxPayloadLength:1024,idleTimeout:120
  }
});
await client.login(token);
