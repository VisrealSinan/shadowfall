/* Shadowfall — perspective battlefield. Game x and y stay on the ground, z is elevation.
   Instances share unit meshes. Only the per-frame transforms and colours are streamed. */
const Field3D = (() => {
  'use strict';
  const {sin, cos, abs, PI, max, min, hypot, atan2} = Math;
  const modes = ['Hunt · 3D', 'Overhead · 3D', 'Classic · 2D'];
  let mode = 0, active = false, failed = false, gl, canvas, fx, overlay, program, uniforms;
  let pitch, rise, focal, zoom, halfW, halfH, cameraX, cameraY, t, biome;
  const meshes = {}, colors = new Map();
  function rgb(hex) {
    if (colors.has(hex)) return colors.get(hex);
    const n = typeof hex === 'number' ? hex : parseInt(String(hex).replace('#',''),16);
    const c = [(n>>16&255)/255,(n>>8&255)/255,(n&255)/255];
    colors.set(hex,c);
    return c;
  }
  const vert = `#version 300 es
    layout(location=0) in vec3 point;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 origin;
    layout(location=3) in vec3 size;
    layout(location=4) in vec3 angles;
    layout(location=5) in vec4 color;
    uniform vec4 lens;
    uniform float focal;
    uniform highp int pass;
    out vec3 world, N;
    out vec4 tint;
    out vec2 uv;
    mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
    void main(){
      uv=point.xy;
      vec3 p=point*size, n=normal/max(size,vec3(0.001));
      p.yz=rot(angles.x)*p.yz; n.yz=rot(angles.x)*n.yz;
      p.xz=rot(angles.y)*p.xz; n.xz=rot(angles.y)*n.xz;
      p.xy=rot(angles.z)*p.xy; n.xy=rot(angles.z)*n.xy;
      world=p+origin;
      N=normalize(n);
      tint=color;
      if(pass==4 && origin.z>2.){
        world=origin+vec3(point.x*size.x,-point.y*size.y*lens.z,point.y*size.y*lens.w);
      }
      if(pass==1){
        world.xy+=world.z*vec2(.52,.36);
        world.z=0.;
      }
      float d=dot(world.yz,lens.wz);
      float w=1.-d/focal;
      vec2 xy=vec2(world.x,world.z*lens.w-world.y*lens.z);
      float depth=-d/(focal*1.65);
      if(pass==0) depth=.94*w;
      if(pass==1) depth=.92*w;
      gl_Position=pass==5?vec4(point.xy,.99,1.):vec4(xy/lens.xy,depth,w);
    }`;
  const frag = `#version 300 es
    precision highp float;
    in vec3 world,N;
    in vec2 uv;
    in vec4 tint;
    uniform highp int pass;
    uniform vec4 lens;
    uniform vec2 center;
    uniform vec3 turf, terrainB, pathColor, haze;
    uniform float time, paved, town;
    out vec4 pixel;
    float rand(vec2 p){
      vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
      q+=dot(q,q.yzx+33.33);
      return fract((q.x+q.y)*q.z);
    }
    float noise(vec2 p){
      vec2 v=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(rand(v),rand(v+vec2(1,0)),f.x),mix(rand(v+vec2(0,1)),rand(v+1.),f.x),f.y);
    }
    vec3 floorColor(vec2 p){
      float grain=rand(floor(p*1.15));
      float fleck=noise(p*.115), small=noise(p*.04), big=noise(p*.012);
      float a=.5*big+.33*small+.17*fleck;
      vec3 c=mix(turf,terrainB,smoothstep(.22,.77,a));
      float j=floor(p.y/1500.+.5);
      float road=abs(p.y-(1500.*j+170.*sin(p.x/520.+1.7*j)+55.*sin(p.x/190.+3.1*j)));
      float r=town>0.?length(p):road;
      float edge=town>0.?town-12.:24.+(small-.5)*16.+(fleck-.5)*9.;
      float path=1.-smoothstep(edge-7.,edge+8.,r);
      c=mix(c,pathColor,path*(.6+.35*big));
      if(paved+path>.15){
        vec2 b=p/vec2(31.,19.);
        b.x+=floor(b.y)*.5;
        vec2 v=abs(fract(b)-.5);
        float mortar=smoothstep(.408,.49,max(v.x,v.y)+.2*max(0.,v.x+v.y-.74));
        c*=1.+max(path*.74,paved)*(.23*(rand(floor(b))-.5)-.38*mortar+.12*smoothstep(.35,.43,v.y));
      }
      if(town>0.){
        c+=vec3(.22,.16,.07)*(1.-smoothstep(.4,1.6,abs(r-74.)));
        c*=1.-.85*smoothstep(town,town+17.,r);
      }
      c*=.74+.15*grain+.22*fleck+.15*small;
      float sky=noise(p*.005+vec2(time*.016,.0));
      return c*(.8+.44*sky)+vec3(.028,.053,.055)*exp(-dot(world.xy,world.xy)/18000.);
    }
    void main(){
      if(pass==5){
        vec2 pos=uv*vec2(lens.x/lens.y,1.);
        float m=length(pos-vec2(lens.x/lens.y*.66,.55));
        float cloud=noise(pos*vec2(4.,11.)+time*.025)*.7+.3*noise(pos*vec2(14.,24.));
        vec3 c=mix(vec3(.043,.033,.12),vec3(.61,.37,.52),pow(1.-clamp(uv.y,0.,1.),1.65));
        c+=vec3(.23,.28,.43)*exp(-m*3.)+vec3(.11,.1,.2)*cloud;
        c+=step(.996,rand(floor(pos*135.)))*.54;
        c=mix(c,vec3(1.,.92,.73),1.-smoothstep(.177,.181,m));
        c=mix(c,vec3(.24,.17,.37),smoothstep(.51,.9,cloud)*.8);
        for(int i=0;i<3;i++){
          float k=float(i);
          float h=.24-.13*k+noise(vec2(pos.x*3.+32.*k,17.))*.26+noise(vec2(pos.x*14.,k))*.08;
          if(uv.y<h)c=vec3(.28,.22,.41)-k*vec3(.074,.048,.097)+.07*(h-uv.y);
        }
        pixel=vec4(c,1.);return;
      }
      if(pass==1){pixel=vec4(.016,.015,.065,.44);return;}
      if(pass==3 || pass==4){
        float fall=max(0.,1.-dot(uv,uv));
        pixel=vec4(tint.rgb,tint.a*fall*fall);return;
      }
      vec3 col;
      if(pass==0){col=floorColor(world.xy+center);}
      else {
        if(tint.a<-.9){
          // Cut away only the portion of foreground scenery that would cover the hero.
          vec2 delta=vec2(world.x,world.y*lens.z-world.z*lens.w+16.);
          if(length(delta/vec2(27.,36.))<1.)discard;
        }else if(tint.a<0. && rand(gl_FragCoord.xy)>-tint.a)discard;
        vec3 n=normalize(N);
        float key=max(0.,dot(n,normalize(vec3(-.52,-.36,1.))));
        float rim=pow(1.-abs(dot(n,vec3(0.,lens.w,lens.z))),3.);
        float fill=.52+.22*n.z;
        col=tint.rgb*(fill*vec3(.82,.91,1.15)+key*vec3(.78,.72,.57));
        col+=vec3(.14,.22,.3)*rim*(.42+key);
        col*=.77+.23*smoothstep(0.,10.,world.z);
        col+=max(tint.a,0.)*tint.rgb;
      }
      float mist=smoothstep(.28,lens.z<.4?4.6:1.85,-world.y/lens.y);
      pixel=vec4(mix(col,haze,.66*mist),1.);
    }`;

  // Build flat-shaded solids from rings. Radii and heights use [-1, 1] local coordinates.
  function geometry(name, sides, profile) {
    const data=[];
    function tri(a,b,c){
      const [x,y,z]=b.map((v,i)=>v-a[i]),[u,v,w]=c.map((q,i)=>q-a[i]);
      const n=[y*w-z*v,z*u-x*w,x*v-y*u], l=hypot(...n);
      if(l<1e-6)return;
      for(const p of [a,b,c])data.push(...p,...n.map(k=>k/l));
    }
    if(!sides){
      const a=[-1,-1,0],b=[1,-1,0],c=[1,1,0],d=[-1,1,0];
      tri(a,b,c);tri(c,d,a);
    } else {
      const ring=(i,[r,h])=>{
        const a=(i+.5)*2*PI/sides;
        return [r*cos(a),r*sin(a),h];
      };
      for(let j=1;j<profile.length;j++) for(let i=0;i<sides;i++){
        const a=ring(i,profile[j-1]), b=ring(i+1,profile[j-1]), c=ring(i+1,profile[j]), d=ring(i,profile[j]);
        tri(a,b,c);tri(c,d,a);
      }
    }
    const vao=gl.createVertexArray(), instances=gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
    for(let i=0;i<6;i++){
      if(i===2)gl.bindBuffer(gl.ARRAY_BUFFER,instances);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,i===5?4:3,gl.FLOAT,false,i<2?24:52,(i<2?i:i-2)*12);
      gl.vertexAttribDivisor(i,i<2?0:1);
    }
    meshes[name]={vao,instances,vertices:data.length/6,buffer:new Float32Array(13*256),count:0};
  }

  function init(){
    canvas=document.getElementById('world3d');
    fx=document.getElementById('fx3d');
    gl=canvas.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:false});
    if(!gl || !gl.createVertexArray || typeof gl.VERSION!=='number' || !gl.getParameter(gl.VERSION))throw Error('WebGL 2 unavailable');
    canvas.onwebglcontextlost=e=>{e.preventDefault();failed=true;hide();setMode(mode);};
    canvas.onwebglcontextrestored=()=>{gl=null;failed=false;setMode(mode);};
    overlay=fx.getContext('2d');
    program=gl.createProgram();
    for(const [kind,source] of [[gl.VERTEX_SHADER,vert],[gl.FRAGMENT_SHADER,frag]]){
      const sh=gl.createShader(kind);
      gl.shaderSource(sh,source);gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
      gl.attachShader(program,sh);gl.deleteShader(sh);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    uniforms={};
    for(const key of ['lens','center','focal','pass','turf','terrainB','pathColor','haze','time','paved','town'])
      uniforms[key]=gl.getUniformLocation(program,key);
    const solid=(r,s)=>[[0,-1],[r,-1],[s,1],[0,1]];
    geometry('sky');geometry('floor');geometry('shade');geometry('light');
    geometry('box',4,solid(Math.SQRT2,Math.SQRT2));
    geometry('rod',8,solid(1,1));
    geometry('spire',7,solid(1,0));
    geometry('skirt',8,solid(1,.64));
    geometry('orb',8,[[0,-1],[.8,-.68],[1,.06],[.72,.76],[0,1]]);
    geometry('jewel',5,[[0,-1],[1,.22],[0,1]]);
    geometry('ring',40,[[1,0],[.94,0]]);
  }
  function hide(){
    active=false;
    if(canvas){fx.hidden=true;if(state!=='title'||failed||mode===2)canvas.hidden=true;}
  }
  function setMode(value){
    mode=Number.isInteger(value)&&modes[value]?value:0;
    $('fieldCamera').textContent=failed?'Classic · 2D (WebGL unavailable)':modes[mode];
    if(mode===2)hide();
    $('fieldCamera').setAttribute('aria-label','Field camera, '+$('fieldCamera').textContent+'. Press to cycle.');
  }
  function cycle(){
    if(failed)return;
    save.fieldCamera=(mode+1)%modes.length;
    setMode(save.fieldCamera);persist();
  }
  function screen(x,y){
    const dx=(x-QCX)*ZOOM,dy=(y-QCY)*ZOOM;
    const k=active?zoom/max(.15,1-dy*zoom*rise/(H*1.95)):1;
    return [W/2+dx*k,H/2+dy*k*(active?pitch:1)];
  }
  function visible(x,y,m){
    const dx=x-cameraX,dy=y-cameraY, w=1-dy*rise/focal;
    return w>0 && abs(dx)<halfW*w+m && abs(dy*pitch)<halfH*w+m;
  }
  function draw(pass,name){
    const m=meshes[name];
    if(!m.count)return;
    gl.uniform1i(uniforms.pass,pass);
    gl.bindVertexArray(m.vao);
    if(pass!==2){
      gl.bindBuffer(gl.ARRAY_BUFFER,m.instances);
      gl.bufferData(gl.ARRAY_BUFFER,m.buffer,gl.STREAM_DRAW,0,m.count*13);
    }
    gl.drawArraysInstanced(gl.TRIANGLES,0,m.vertices,m.count);
  }
  const solids=['rod','box','skirt','spire','orb','jewel','ring'];
  function flush(titleView=false){
    const u=uniforms;
    gl.useProgram(program);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.uniform4f(u.lens,halfW,halfH,pitch,rise);
    gl.uniform2f(u.center,cameraX-(G?.town?.cx||0),cameraY-(G?.town?.cy||0));
    gl.uniform1f(u.focal,focal);
    gl.uniform1f(u.time,t);
    gl.uniform1f(u.paved,biome[4]);
    gl.uniform1f(u.town,!titleView&&G?.town?TOWN_R:0);
    ['turf','terrainB','pathColor','haze'].forEach((k,i)=>gl.uniform3fv(u[k],rgb(biome[i])));
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LESS);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    if(titleView)draw(5,'sky');
    draw(0,'floor');
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    for(const name of solids)draw(1,name);
    gl.depthMask(false);draw(3,'shade');gl.depthMask(true);
    gl.disable(gl.BLEND);
    for(const name of solids)draw(2,name);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);
    gl.depthMask(false);draw(4,'light');gl.depthMask(true);gl.disable(gl.BLEND);
  }

  let ox,oy,oz,scale,yaw,c,s,flash,fade;
  function base(x,y,z=0,angle=0,k=1){
    ox=x-cameraX;oy=y-cameraY;oz=z;scale=k;yaw=angle;
    c=cos(angle)*k;s=sin(angle)*k;flash=0;fade=0;
  }
  function part(name,col,x,y,z,w,d,h,rx=0,ry=0,rz=0,emission=0){
    const m=meshes[name],i=m.count++*13;
    if(i>=m.buffer.length){
      const big=new Float32Array(m.buffer.length*2);big.set(m.buffer);m.buffer=big;
    }
    const b=m.buffer, color=rgb(col);
    b[i]=ox+c*x-s*y;b[i+1]=oy+s*x+c*y;b[i+2]=oz+scale*z;
    b[i+3]=w*scale;b[i+4]=d*scale;b[i+5]=h*scale;
    b[i+6]=rx;b[i+7]=ry;b[i+8]=yaw+rz;
    b[i+9]=color[0]+flash;b[i+10]=color[1]+flash;b[i+11]=color[2]+flash;
    b[i+12]=fade||emission;
  }
  const box=(...a)=>part('box',...a), orb=(...a)=>part('orb',...a), cone=(...a)=>part('spire',...a),
    rod=(...a)=>part('rod',...a),gem=(...a)=>part('jewel',...a), skirt=(...a)=>part('skirt',...a);
  function shade(r,d=r*.83){part('shade',0x040318,0,0,.22,r,d,1,0,0,0,.78);}
  function light(col,x,y,z,r,a=.5){part('light',col,x,y,z,r,r,1,0,0,0,a);}
  function circle(col,r,z=1){part('ring',col,0,0,z,r,r,1,0,0,0,.55);}
  const gold=0xe7ad51, ivory=0xffe7af, steel=0x9daec5, ink=0x17152a, wood=0x573833, bronze=0x97643c;
  const sides=[-1,1];

  function eyes(col,y,z,spacing=4,size=1){
    for(const i of sides){
      orb(ink,i*spacing,y,z,2.4*size,1.5*size,2.6*size);
      orb(col,i*spacing,y+1.1*size,z+.5*size,1.45*size,size,1.65*size,0,0,0,1);
    }
  }
  function crown(metal,jewel,h){
    rod(metal,0,0,h,10,9,1.8);
    for(let j=0;j<7;j++){
      const a=j*2*PI/7;
      cone(metal,sin(a)*8,cos(a)*8,h+4,2.4,2.4,j?5:7);
    }
    gem(jewel,0,9,h+2,2.6,1.4,4,0,0,0,.6);
  }
  function staff(x,y,z,trim,crystal,sickle){
    rod(wood,x,y,z+2,1.35,1.35,21);
    for(const h of [-15,13,19])rod(trim,x,y,z+h,2,2,1.35);
    if(sickle){
      box(steel,x+8,y,z+21,10,1.5,2,0,-.25);
      cone(ivory,x+19,y,z+15,2,2,7,0,-2.7);
    } else {
      for(const i of sides)cone(trim,x+i*3,y,z+23,1.5,1.5,4,0,-i*.35);
      gem(crystal,x,y,z+26,4,4,6,0,0,t*2,.65);
      light(crystal,x,y,z+27,14,.65);
    }
  }
  function blade(i,y,z,trim,h,angle){
    const x=i*14;
    box(trim,x,y,z+1,4.5,1.25,1.1);
    gem(0xd5f6fb,x,y+sin(angle)*h,z+cos(angle)*h,2.5,1.4,h+1,-angle,0,0,.24);
  }
  function hero(P,G,showcase=false){
    const cls=G.cls,race=G.race,cosmetic=showcase?{}:heroCos(cls,race);
    const palette=CLASS_PAL[cls], armor=ARMOR_BY_ID[cosmetic.armor], outfit=armor||(G.outfit!=='crimson'&&OUTFITS[G.outfit])||palette;
    const suit=save.gearOver&&G.gear?gearLook(G.gear,cls):null;
    const primary=showcase?0x55344d:suit?.chest?.c||outfit.cloak, trim=outfit.trim, accent=outfit.acc||palette.acc,
      dark=outfit.cloak2, glow=outfit.eye||palette.eye||0x7afefe;
    const jp=showcase?null:jumpPose(), attack=P.atk||0, step=P.moving?sin(t*14):0, swing=sin(PI*attack);
    const body=RACES[race]?raceLook(race,cosmetic):{};
    const k=(G.ancientT>0?1.55:1)*(race==='dwarf' ? 0.91:race==='ogre'?1.14:1);
    const target=P.moving?atan2(-P.vx,P.vy):-(P.facing||1)*.32;
    if(!showcase&&lastPlayer!==P){heading=target;lastPlayer=P;}
    const delta=target-heading;
    heading+=atan2(sin(delta),cos(delta))*min(1,max(0,t-lastTime)*16);
    lastTime=t;
    if(!showcase){
      base(P.x,P.y);
      shade(23);circle(glow,17+sin(t*3)*.65);
      light(glow,0,0,1,42,.34);
    }
    if(showcase)base(P.x,P.y,11,-.55+.1*sin(t*.9),1.84);
    else base(P.x,P.y,(jp?.h||0)/rise,heading,k);
    flash=G.hurtFlash>0 ? 0.5:0;
    if((P.inv>0&&Math.floor(t*16)%2)||G.v30?.hideT>0)flash=.32;
    if(cls==='bearlina'||G.form==='cat'){
      beast(cls==='bearlina'?0x945934:primary,glow,step,true);
      return;
    }
    const bob=abs(step)*2+.48*sin(t*3), h=35+bob;
    const helm=suit?.head?.c||primary;
    const plate=/paladin|bloodknight|paragon|engineer/.test(cls);
    for(const i of sides){
      const lift=max(0,i*step)*5,reach=i*step*5;
      box(dark,i*4,reach*.5,9+lift*.5,3.3,3.5,6,-i*step*.5);
      orb(dark,i*4.5,reach+1,3+lift,4.1,6.2,3.5);
      box(ink,i*4.5,reach+1,1+lift,3.8,5.3,1);
      box(trim,i*4,reach,6+lift,3.9,4,1);
      // Split mantle and moving hem
      const tail=-7-abs(step)*4+sin(5*t+i);
      box(primary,5*i,tail,17+bob,5.6,1.6,13,-.32-abs(step)*.25,i*.13);
      box(trim,6*i,tail-4-abs(step)*3,6+bob,5.4,1.8,1);
    }
    skirt(primary,0,0,17+bob,10,7.8,8);
    rod(dark,0,0,16+bob,9.6,7.8,2);
    box(trim,0,8,16+bob,2,.8,2);
    for(const i of sides){
      box(bronze,4*i,6,20+bob,1,1.2,6,0,-i*.77);
      gem(trim,6*i,6,13+bob,1.25,.9,2.6);
      orb(trim,i*10,3,h-9,1.5,2.7,1.6);
    }
    gem(glow,0,9,h-10,2,1.2,3,0,0,0,.32);
    rod(accent,0,0,h-9,11,9,3);
    rod(trim,0,0,h-11,11,9,.7);
    const handY=6+swing*8,handZ=20+bob+swing*5;
    for(const i of sides){
      const y=i===-1?handY:5-step*3,z=i===-1?handZ:19+bob;
      orb(suit?.shoulders?.c||trim,i*10,0,h-10,5,6,4.5);
      orb(plate?steel:primary,i*10,0,h-8.6,5,5.5,4);
      box(dark,i*12,y/2,z+1,3.4,y/2+2,3);
      orb(ink,i*13,y,z,3.5,3.8,3.5);
    }

    orb(helm,0,0,h,11.7,10,11);
    orb(race==='shade'||cls==='reaper'?ink:body.fur||body.skin||ink,0,5,h-.8,9.3,7,8.5,.24);
    if(plate||cls==='rogue'||cls==='visage')orb(dark,0,9,h-2,9.3,4,5);
    if(race==='cat'||race==='kitsune'){
      const tails=race==='kitsune'?(G.level>=20?3:G.level>=10?2:1):1;
      for(let i=0;i<tails;i++){
        const a=(i-(tails-1)/2)*.65+.25*sin(t*4);
        gem(body.fur||accent,10*sin(a),-16,17,4,5,12,.88,a);
        gem(ivory,16*sin(a),-22,23,3,4,7,.88,a);
      }
    }
    if(cls==='myers')orb(ivory,0,8,h-.5,9,5,9);
    eyes(glow,11,h+1,4,1.05);
    if(showcase){
      for(const i of sides){
        box(ink,i*4,12,h+3,2.45,.72,.5,0,-i*.29);
        gem(trim,i*9,7,h-1,1,1,4);
        orb(ivory,i*4-.5,13.1,h+2,.6,.5,.6,0,0,0,.65);
      }
    }
    for(const i of sides){
      if(race==='cat'||race==='kitsune')cone(body.fur||accent,8*i,1,h+10,4.7,3.6,6,0,-.24*i);
      if(race==='elf'||race==='troll')cone(body.skin||ivory,11*i,2,h+2,3,2,6,0,-i*1.05);
      if(race==='ogre')cone(ivory,i*6,11,h-2,2,1.5,4);
      if(race==='scale'||cls==='bloodknight'||cls==='warlock')cone(trim,i*9,-2,h+9,3,3,7,.4,-.5*i);
      if(race==='undead')box(ivory,i*3,10,h-4,2.6,2,2);
      if(race==='goose')orb(0xffa726,2*i,13,h-2,4,5,2.2);
      if(race==='dwarf')gem(body.hair||bronze,i*3,10,h-5,5,3.5,7);
      box(trim,i*5.1,8,h+6,5.9,1.5,1,0,-i*.27);
    }
    gem(glow,0,9,h+5,2.2,1.7,3,0,0,0,.65);
    if(/mage|alchemist|gunslinger|bard/.test(cls)){
      rod(primary,0,0,h+7,15,14,1.4);
      if(cls==='mage')cone(primary,0,-2,h+17,10,10,12,.22);
      else skirt(primary,0,0,h+11,9,9,4);
      rod(trim,0,0,h+9,9.6,9.6,1.2);
    }
    if(/summoner|visage|unraveler|tibopoteto/.test(cls)){
      const mask=cls==='summoner'||cls==='visage'?ivory:trim;
      for(const i of sides){
        gem(mask,i*7,10,h+1,3.4,1.8,7,0,i*.2);
        cone(mask,i*10,-2,h+7,2.6,3,7,.4,i*.4);
      }
    }
    if(cls==='maestro'){
      rod(ink,0,0,h+7,14,14,1);rod(primary,0,0,h+12,9,9,6);
      rod(trim,0,0,h+9,9.2,9.2,1);rod(trim,-14,handY,handZ+7,1,1,12);
    }else if(/paragon|chrono|paladin/.test(cls))crown(trim,glow,h+7);
    if(/shaman|druid/.test(cls)||G.form==='tree'){
      for(const i of sides){
        cone(wood,10*i,-2,h+8,3,3,11,.1,-i*.5);
        for(let j=0;j<3;j++)gem(accent,i*(9+j*3),0,h+11+j*3,2,3,5);
      }
    }
    if(/rogue|myers|bloodknight|paladin|paragon|river/.test(cls)){
      blade(-1,handY,handZ,trim,cls==='rogue'?9:15,.4+swing*1.55);
      if(cls==='rogue'||cls==='river')blade(1,5-step*3,19+bob,trim,9,.6);
      if(plate){rod(accent,14,9,20,9,10,2,1.2);gem(trim,14,11,21,4,2,8);}
    }else if(cls==='ranger'||cls==='bard'){
      for(const i of sides)box(trim,-14,handY,handZ+i*8,1.4,1.3,9,i*.45);
      box(ivory,-14,handY-4,handZ,.35,.35,16);
      if(cls==='bard')orb(wood,-13,handY,handZ-5,7,3,8);
    }else if(/gunslinger|engineer/.test(cls)){
      box(steel,-13,handY+5,handZ+3,3,8,3);box(trim,-13,handY+12,handZ+3,3.5,1.5,3.5);
      if(cls==='engineer')rod(bronze,0,-10,24,7,6,10);
    }else if(cls==='alchemist'){
      orb(glow,-14,handY,handZ+5,5,5,6,0,0,0,.6);rod(bronze,-14,handY,handZ+11,2,2,2);
    }else if(cls!=='maestro')staff(-15,handY,handZ,trim,glow,cls==='reaper');
    if(cosmetic.aura||cls==='rift'||cls==='chrono')for(let i=0;i<5;i++)
      gem(glow,18*cos(t+i*1.257),18*sin(t+i*1.257),28+5*sin(t*3+i),1,1,3,0,0,0,.65);
  }
  let lastPlayer,lastTime=0,heading=0;
  function beast(fur,eye,step,hero=false){
    const h=16+abs(step)*2;
    orb(fur,0,0,h,12,16,10);
    orb(fur,0,11,h+6,11,10,10);
    orb(0xaf845b,0,19,h+5,6,5,4);
    orb(ink,0,22,h+7,3,3,2);
    for(const i of sides){
      for(const j of sides){
        const y=j*9+i*j*step*3,z=max(0,i*j*step*4);
        skirt(fur,i*7,y,8+z,4.3,4.8,7);
        orb(0x3a2430,i*7,y+1,3+z,4.8,5.7,3.8);
        if(hero){
          rod(bronze,i*7,y,6+z,4.6,5,1.25);
          for(let q=-1;q<=1;q++)gem(ivory,i*7+q*2.3,y+6,2+z,.8,1.1,1.8,1.2);
        }
      }
      cone(fur,i*7,9,h+14,4,4,6,0,-i*.28);
      if(hero){
        orb(bronze,i*10,0,h+6,5,7,4);
        orb(0x3d7741,i*10,0,h+7,5.2,7.2,4);
        for(let q=0;q<3;q++)gem(0x96bd55,i*(11+q),4-q*3,h+10,2,3,5,0,-i*.54);
        orb(fur,7*i,10,h+13,4,3,4);
      }
    }
    cone(fur,step*4,-16,h+3,4,5,10,1.25,step*.35);
    eyes(eye,18,h+9,5);
    if(hero)for(const i of sides){
      orb(ink,i*5,20.2,h+9,1,1,1.25);
      orb(ivory,i*5-.56,21,h+10,.5,.5,.5,0,0,0,.7);
    }
  }

  function enemy(e,ally=false){
    if(e.dead||e.under||!visible(e.x,e.y,100))return;
    const key=e.type, def=ETYPES[key]||{}, big=e.boss||e.mini;
    const size=ally?(MDEF[key]?.size||36)*(e.sc||1):eSz(key)*(e.sc??1);
    const k=max(.01,size/43), clock=e.frzT>0?0:t, a=clock*8+(e.seed||0)*6;
    const step=sin(a), wind=!ally&&eWind(e,def);
    const fly=def.fly||/wisp|ghost|shade|mote|moth|bat|seraph|gloom|wraith/.test(key);
    const metal=big?gold:steel, tint=ally?0x378f94:def.puff||0x773580;
    const eye=ally?0x7cffff:wind?0xfff063:e.elite?0xffae27:0xff4875;
    base(e.x,e.y,0,0,k);
    shade(fly?12:17);
    if(big||e.elite)circle(eye,17);
    if(ally)circle(0x56ffb2,15);
    const rot=atan2(e.x-P.x,P.y-e.y)+(ally?PI:0);
    base(e.x,e.y,(fly?10+3*sin(a*.5):0)*k,rot,k*(wind?1.1:1));
    flash=e.flash>0 ? 0.74:e.frzT>0 ? 0.22:0;
    if(e.st==='blink')fade=-.42;
    if(/mimic|greatgift|roomcart/.test(key)){
      box(wood,0,0,9,14,10,8);
      box(tint,0,-2,23+step,14,10,5,.32);
      for(const i of sides)box(gold,i*10,0,9,1.4,11,8);
      for(let i=-2;i<=2;i++)cone(ivory,i*5,9,19,2,2,3);
      eyes(eye,9,11,5);
    }else if(/compiler|firewall|huskproc|cacheskit|automaton|statichead|sentinel|assembly|archivist|clockwarden|sovereign|gatekeeper/.test(key)){
      box(slab,0,0,19,8,7,10);
      box(tint,0,0,28,11,10,7);
      box(ink,0,9,28,10,2,5);
      box(eye,0,11,28,7,1,1.5,0,0,0,1);
      for(const i of sides){
        box(metal,i*13,0,18,4,6,8,i*.3);
        box(ink,i*6,i*step*4,6,4,5,6);
        gem(tint,i*14,4,20,3,3,6,0,0,0,.56);
      }
    }else if(/bomb|snowball|ornament|crystalbit|cauldron|totem|bloat/.test(key)){
      orb(tint,0,0,14,14,13,14);
      rod(metal,0,0,26,6,6,3);
      if(/bomb/.test(key))flame(0,0,29,.5);
      else gem(tint,0,0,32,4,4,6,0,0,t,.8);
      eyes(eye,11,17);
    }else if(/wolf|hound|pack|tusk|boar|mare|lizard|stag|drake|wyvern|moonhowl|whelp/.test(key)){
      beast(tint,eye,step);
      if(/stag|tusk|drake/.test(key))crown(metal,eye,30);
    }else if(/bat|moth|harpy|hawk|gargoyle|wing|gnat|hornet|flitter/.test(key)){
      orb(ink,0,0,13,8,8,9);
      for(const i of sides){
        cone(tint,i*6,0,20,4,3,6,0,-i*.25);
        for(let j=0;j<3;j++)gem(j===1?ink:tint,i*(13+j),3-j*6,14+6*step,5,5,12-j*2,0,i*(1.57+step*.5));
      }
      eyes(eye,6,16,3);
    }else if(/skitter|widow|spider|spinner|mite|grub|worm/.test(key)){
      orb(tint,0,-5,11,12,14,10);orb(ink,0,7,9,9,8,7);
      for(const i of sides)for(let j=-1;j<=1;j++)
        cone(ink,13*i,j*10+step*i,6,2.5,2,10,j*.4,-i*2.24);
      eyes(eye,13,12);
    }else if(/slime|blob|ooze|split|slag|sprout|puffcap|mosslet|weepmass|pump|gourd|rotwood/.test(key)){
      orb(tint,0,0,11,15,14,12+2*step);
      if(/pump|gourd|sprout|moss|wood/.test(key))cone(0x82ac51,2,0,25,4,4,6,0,.5);
      if(key==='puffcap')skirt(0xe44363,0,0,23,17,17,7);
      eyes(eye,12,14);
    }else if(/wisp|ghost|shade|mote|sprite|seer|wraith|spect|glimmer|lantern|sobber|weeper|wickling/.test(key)){
      for(let j=0;j<3;j++)gem(tint,4*(j-1),-6-j*3,9+sin(a+j)*3,4,5,10,.8+j*.22);
      orb(tint,0,0,15,12,11,13);
      orb(0x221534,0,5,15,10,8,10);
      for(const i of sides)cone(tint,i*8,-1,23,4.5,5,9,.52,-i*.28);
      eyes(eye,11,18,4,1.15);
      light(eye,0,10,20,14,.52);
    }else{
      const bone=/bone|archer|skeleton/.test(key),heavy=def.heavy||big||/armor|brute|golem|knight|guard|shield/.test(key);
      const coat=bone?0x827579:tint, head=bone?0xeedbbc:heavy?0x68738a:coat;
      const h=26+abs(step)*2;
      for(const i of sides){
        box(ink,i*5,i*step*4,6+max(0,i*step*3),3.5,4,5);
        orb(heavy?metal:coat,i*9,0,h-8,heavy?6:4,5,5);
        box(ink,i*11,3-i*step*3,h-13,3,3,5,wind?1:.4);
        if(heavy||/imp|devil|demon|raider/.test(key))cone(metal,i*8,0,h+7,3,3,6,0,-i*.5);
      }
      skirt(coat,0,0,h-11,10,8,7);
      orb(head,0,0,h,10,9,10);
      if(bone)box(head,0,5,h-5,6,5,4);
      else box(ink,0,7,h,9,3,3);
      eyes(eye,9,h+1);
      if(/archer/.test(key)){
        for(const i of sides)box(bronze,-11,6,h-11+i*6,1,1.5,7,i*.42);
        box(ivory,-11,2,h-11,.35,.35,12);
      }else if(heavy||bone||/hunter|squire|cleaver|butcher|raider|legionary|soldier|recruit|thief/.test(key))
        blade(-1,5,h-11,metal,10,wind ? 0.25:1.12);
      else if(/mage|caster|shaman|witch|caller|healer|cleric|conjurer/.test(key)){
        cone(ink,0,0,h+13,13,13,9);staff(-12,4,16,metal,tint,false);
      }
      if(/shield|guard|knight/.test(key))rod(metal,10,8,15,9,10,2,1.27);
    }
    if(big||e.elite)crown(gold,eye,35+step);
    if(big){
      if(/warden|king|prime|colossus|keeper|knell|juggernaut|tyrant|gate|sovereign/.test(key)){
        for(const i of sides){
          orb(bronze,i*12,0,20,7,7,6);
          for(let j=0;j<3;j++)cone(metal,i*(9+4*j),0,26-j,2.5,3,6,0,-i*j*.28);
        }
        gem(eye,0,8,15,4,3,5,0,0,0,.7);
      }else if(/witch|queen|hag|veil|oracle|stitch|saint|seraph|madame|well|mage/.test(key)){
        for(let j=0;j<6;j++){
          const f=j*PI/3+t;
          gem(tint,21*cos(f),21*sin(f),20+5*sin(2*t+j),2,3,7,0,0,f,.4);
        }
      }
    }
  }

  // Turf, ground variation, road, atmospheric colour, paving, foliage, highlight.
  const biomes={
    forest:[0x1a2e39,0x446959,0x99785b,0x62869b,0,0x206456,0x99cf76],
    castle:[0x201e33,0x474754,0x902742,0x815768,1,0x5e465a,0xff9956],
    heart:[0x201638,0x503058,0xb67562,0x865987,1,0x694175,0xff90c1],
    cellar:[0x101e29,0x435060,0x736660,0x386482,1,0x356064,0x70cfea],
    valor:[0x27322e,0x797543,0xa5855a,0x969174,.2,0x75814a,0xf5c855],
    glade:[0x152e2c,0x5a8450,0xb99d65,0x81a495,0,0x417b42,0xc1f194],
    inferno:[0x20172c,0x573859,0x953968,0x885185,1,0x9f386b,0xff6c9e],
    hollow:[0x475874,0xa3bed1,0x685461,0xc0cde2,.1,0x39717b,0xe2f7ff],
    moonpatch:[0x281e36,0x72523e,0xa86235,0x866284,0,0x9b4128,0xff9639],
    neural:[0x0d1b30,0x234d60,0x296979,0x37658e,1,0x225178,0x4bffff]
  };
  function flame(x,y,z,k=1){
    const f=k*(.9+.1*sin(t*12+ox));
    light(0xff8924,x,y,1,68*k,f*.9);
    for(let i=0;i<4;i++)gem(i===3?0xffea85:0xff6719,x+(i-1)*3*k,y+(i===3?3:0),z+8*f,4*f,4*f,(10+4*cos(i*7+t*13))*f,0,sin(i+t*8)*.25,0,.82);
    light(0xff7918,x,y,z+14*f,30*f,1);
  }
  function pine(age,snow=false){
    const sway=sin(t*1.4+ox+cameraX)*.026;
    skirt(wood,0,0,22,7,7,22);
    for(let j=0;j<5;j++){
      const a=j*1.26;
      cone(wood,cos(a)*6,sin(a)*6,4,3,4,11,0,2.05,a);
    }
    if(age){
      for(const i of sides){
        rod(wood,i*10,1,35,3.9,4,17,0,i*.7);
        cone(wood,i*17,0,53,4,3,15,0,-i*.26);
        cone(wood,i*26,0,46,3,3,11,0,-i*1.3);
      }
      cone(wood,-3,0,54,6,6,22,0,-.24);
      for(let i=0;i<4;i++)orb(biome[5],10*sin(i*2),7*cos(i*2),5,8,8,5);
    }else{
      for(let j=0;j<4;j++){
        const r=31-j*5,z=40+j*16;
        cone(j===0?0x13383e:biome[5],0,0,z,r,r,24,sway,.025,j*1.38);
        cone(snow?0xd4ebff:j===3?biome[6]:0x397969,0,0,z+5,r*.88,r*.88,21,sway,.025,j*1.38);
        for(let i=0;i<6;i++){
          const a=i*1.047+j;
          cone(j===0?0x164440:biome[5],r*.6*sin(a),r*.6*cos(a),z-8,9-j,10-j,15,.32,.08,-a);
        }
      }
    }
  }
  const stone=0x656577, slab=0x45465a;
  function chest(){
    box(wood,0,0,7,13,9,7);rod(bronze,0,0,13,8,8,13,0,PI/2);
    for(const i of sides)box(gold,i*9,0,10,1.4,9.5,10);
    box(gold,0,10,12,3,1.6,4);
    light(0xffbf3a,0,0,23,28,.62);
  }
  function bell(lit){
    const shade=lit?0x8afad9:gold;
    box(slab,0,0,6,21,13,6);box(stone,0,0,13,23,15,2);
    for(const i of sides)box(wood,i*15,0,32,3,4,18);
    box(bronze,0,0,51,22,6,3);
    rod(ink,0,0,45,2,2,6);
    skirt(shade,0,0,35,10,10,8);rod(shade,0,0,26,12,12,2);
    orb(bronze,0,0,22,4,4,4);
    if(lit)light(shade,0,0,28,48,.58);
  }
  function companions(){
    for(const a of HollowBell93.actors())if(!a.warning&&visible(a.x,a.y,100)){
      base(a.x,a.y);shade(33);bell(a.lit);
    }
    for(const m of Shaman92.actors())if(visible(m.x,m.y,80)){
      const col=[0x65edd5,0xff7744,0xc780ff,0x6fcdff][(m.i-1)%4]||ivory;
      base(m.x,m.y);shade(20);circle(col,20+sin(3*t));
      skirt(wood,0,0,17,9,8,17);
      for(const z of [4,18,31])rod(bronze,0,0,z,10,9,2);
      for(const i of sides)gem(col,i*11,0,34,4,4,12,0,i*.72);
      eyes(col,6,25,4);gem(col,0,0,44+2*sin(t*3),7,7,10,0,0,t,.64);
      light(col,0,0,42,26,.65);
    }
    for(const a of DuoEscort91.actors())if(visible(a.x,a.y,80)){
      const col=a.person==='tibo'?0x84ead4:0xc493ec;
      base(a.x,a.y,0,-.24*(a.face||1));shade(20);circle(col,18);
      for(const i of sides)box(ink,i*4,a.moving?i*sin(10*t)*4:0,6,3,4,6);
      skirt(col,0,0,20,11,8,10);
      orb(ink,0,0,37,12,11,12);
      eyes(col,9,39);rod(col,0,0,44,13,12,2);
      gem(gold,0,12,44,2,2,4);
    }
  }
  const decoration={
      forest:['stump','tomb','oldtree'],castle:['rubble','banner','brazier'],
      heart:['hbell','hlamp','hclock'],cellar:['gibbet','barrel','cskulls'],
      glade:['bush','cairn','oldtree'],valor:['hay','banner','crate'],
      inferno:['sign','brazier','lamp'],moonpatch:['jack','cross','scare'],
      hollow:['hwtree','gift','snowpile']
    };
  function prop(o){
    const k=o.k.startsWith('dc_')?decoration[G.map]?.[Number(o.k.slice(-1))-1]||o.k:o.k;
    const r=o.r/(o.s||1), seed=o.id%17;
    base(o.x,o.y,0,sin(seed)*.44,o.s||1);
    shade(r*1.9);
    if(o.y>P.y-5&&o.y<P.y+165&&abs(o.x-P.x)<r+22)fade=-1;
    if(k==='hbell')bell(false);
    else if(k==='hclock'){
      box(wood,0,0,28,14,9,28);rod(bronze,0,6,49,18,18,6,PI/2);
      rod(ivory,0,13,49,15,15,1,PI/2);
      for(let j=0;j<12;j++)box(ink,sin(j*PI/6)*12,14,49+cos(j*PI/6)*12,.8,1,1);
      box(ink,0,15,54,1,1,6);box(ink,4,15,49,4,1,1);
    }else if(k.startsWith('nf')){
      box(slab,0,0,18,r,r,18);box(ink,0,0,37,r+2,r+2,2);
      for(let j=0;j<4;j++)box(biome[6],0,r,10+5*j,r*.6,1,1,0,0,0,.5);
      if(k==='nfcore')gem(biome[6],0,0,58,12,12,18,0,0,t,.65);
    }else if(/crate|gift/.test(k)){
      const wrap=k.includes('gift');
      box(wrap?0x9c1a41:wood,0,0,r,r,r,r);
      for(const i of sides)box(wrap?gold:bronze,0,r,r,1.4,1,r*1.33,0,i*.78);
      box(wrap?gold:bronze,0,0,2*r,2,r,1);
    }else if(/tree/.test(k))pine(/old|mp/.test(k),k==='hwtree');
    else if(/stump|barrel|cask/.test(k)){
      rod(wood,0,0,10,r,r,10);rod(0xb78655,0,0,20,r*.8,r*.8,.6);
      if(!k.includes('stump'))for(const z of [4,15])rod(slab,0,0,z,r+1,r+1,1.2);
    }else if(/rock|boulder|rubble|stone|pile|cairn|bush|hay|midden/.test(k)){
      for(let j=0;j<5;j++){
        const a=j*1.57,d=j?r*.48:r;
        orb(k.includes('bush')?biome[5]:k.includes('hay')?bronze:j?slab:stone,j?r*cos(a):0,j?r*sin(a):0,d*.63,d*1.2,d,d*.94,.1*j,.24,j);
      }
    }else if(/wall|rail|fence|rope|barr/.test(k)){
      for(const i of sides)box(slab,i*11,0,13,4,6,13);
      for(const z of [7,18])box(stone,0,0,z,16,5,4);
      if(k.includes('wall'))box(steel,0,0,25,16,7,2);
    }else if(/fire|brazier|lamp|lantern|candle|forge|jack/.test(k)){
      const h=k==='campfire'?3:37;
      if(h>3){box(slab,0,0,18,4,4,18);box(bronze,0,0,36,9,9,3);}
      else for(let i=0;i<8;i++)orb(stone,12*sin(i*.785),12*cos(i*.785),3,4,4,3);
      flame(0,0,h,k==='campfire'?max(.12,w29FireOf(o)):1);
    }else if(/tomb|grave|cross|crypt|skull/.test(k)){
      box(slab,0,0,3,13,7,3);box(stone,0,0,17,10,4,12);orb(stone,0,0,28,10,4,7);
      box(ink,0,4,22,1,1,7);box(ink,0,4,25,5,1,1);
    }else if(/tent/.test(k)){
      cone(0x994154,0,0,24,31,31,24);cone(ink,0,18,13,10,14,14);
      rod(gold,0,0,49,2,2,8);
    }else if(/chest|crate|gift|cart/.test(k))chest();
    else if(/banner|sign|scare|quest|gibbet/.test(k)){
      rod(wood,0,0,30,2,2,30);box(bronze,0,0,55,15,2,2);
      box(0x9f1939,0,2,39,11,1,16);gem(gold,0,3,40,6,2,10);
    }else{
      const h=o.low?17:o.tall?55:32;
      box(slab,0,0,4,r+3,r+3,4);
      skirt(stone,0,0,h/2,r,r,h/2);
      for(const z of [10,h])box(slab,0,0,z,r+1,r+1,2.5);
      box(bronze,0,0,h+2,r,r,1);
      if(!/pillar/.test(k)||k.startsWith('nf')){
        gem(biome[6],0,0,h+13+sin(t*2+seed)*2,6,6,10,0,0,t,.6);
        light(biome[6],0,0,h+12,26,.52);
      }
    }
  }
  function scatter(){
    // Non-colliding ground cover is deterministic and never consumes the simulation RNG.
    const cell=43, ix=Math.floor(cameraX/cell),iy=Math.floor(cameraY/cell);
    const cols=Math.ceil(halfW*1.32/cell)+1, rows=Math.ceil(halfH*2/cell)+2;
    for(let i=ix-cols;i<=ix+cols;i++)for(let j=iy-rows;j<=iy+rows;j++){
      const n=hash2(i,j)>>>0, x=i*cell+n%41,y=j*cell+((n>>>8)%41), v=n>>>16;
      if(!visible(x,y,25))continue;
      const road=obRoadNear(x,y,27);
      base(x,y,0,n%7,.5+(v%100)/105);
      if(road||biome[4]===1){
        if(v%4===0)orb(0x77707a,0,0,1,3.2,2,1.6);
        if(v%11===0)for(let q=0;q<3;q++)box(biome[6],q*3,0,.4,1,2,.3);
      }else{
        shade(9,6);
        for(let q=-2;q<=2;q++){
          const h=3+((v+q*3)&3);
          cone(q%2?biome[5]:biome[6],q*2,sin(q)*3,h*.66,1.4,1.5,h,0,-q*.34+sin(t*2+x)*.15);
        }
        if(v%7===0){
          for(let q=0;q<3;q++){
            const f=q===1?9:6;
            rod(ivory,q*4,-q,f*.5,1,1,f*.5);
            skirt(q?0xf15b50:0xffb340,q*4,-q,f,3.4,3.4,2);
          }
        }else if(v%6===0){
          orb(slab,7,0,2,6,4,4);orb(stone,12,4,1,3,4,2);
        }
      }
      if(v%13===0){
        const h=20+sin(t*1.8+x)*9;
        light(biome[6],0,0,h,9,.56);
        orb(ivory,0,0,h,1,1,1,0,0,0,.85);
      }
    }
  }
  function town(){
    const T=G.town;
    base(T.cx,T.cy);shade(52);
    rod(stone,0,0,4,39,39,4);rod(0x2d96ac,0,0,8,34,34,1);
    skirt(slab,0,0,20,12,12,13);rod(gold,0,0,34,15,15,2);
    gem(0x44eeff,0,0,54+sin(2*t)*4,12,12,17,0,0,t,.65);
    light(0x49eaff,0,0,54,55,.5);
    for(let i=0;i<48;i++){
      const a=i*PI/24;
      if(i===0||i===1||i===47)continue;
      base(T.cx+sin(a)*TOWN_R,T.cy+cos(a)*TOWN_R,0,-a);
      if(i>14&&i<34&&i%2)pine(false,G.map==='hollow');
      else{
        box(slab,0,0,15,17,8,15);box(stone,0,0,31,17,10,3);
        box(slab,0,0,39,7,8,5);
        if(i%4===0)flame(0,0,44);
      }
    }
    for(const d of townDeco()){
      if(!d.stall&&!d.fire&&!d.lamp)continue;
      base(d.x,d.y,0,d.x<T.cx ? 0.16:-.16);shade(56);
      if(!d.stall){rod(bronze,0,0,17,4,4,17);flame(0,0,34,.7);continue;}
      const cloth={merchant:0x3c8677,smith:0x9f3142,stranger:0x77409b,gambler:0x3450a0}[d.stall];
      if(abs(d.x-P.x)<66&&d.y>P.y&&d.y-P.y<105)fade=-1;
      box(wood,0,-22,22,48,24,22);
      for(const i of sides)box(bronze,i*45,5,33,4,4,33);
      for(let i=-4;i<=4;i++){
        const col=i%2?cloth:0xefd09c;
        box(col,i*12,-8,65,6,30,3,-.37);
        box(col,i*12,19,51,6,2,5);
      }
      box(gold,0,-34,78,56,3,3);
      box(bronze,0,4,19,44,7,4);
      for(let q=-3;q<=3;q++)orb(q%2?cloth:gold,q*10,4,27,4,4,5);
      flame(-42,8,26,.52);
    }
  }
  function npc(n){
    base(n.x,n.y,0,-.15);shade(18);
    const col=NPCS[n.nt]?.col||gold;
    if(n.nt==='shrine'){
      skirt(slab,0,0,12,14,14,12);gem(col,0,0,40+sin(t)*3,9,9,14,0,0,t,.7);
    }else{
      skirt(col,0,0,14,12,10,14);
      orb(ink,0,0,32,11,11,11);
      eyes(ivory,9,34);rod(col,0,0,40,14,14,2);skirt(ink,0,0,45,9,9,4);
      if(n.nt==='smith')box(steel,13,3,22,5,5,9);
    }
    light(col,0,0,1,40,.5);
  }
  function loot(){
    for(const g of gems){
      if(!visible(g.x,g.y,26))continue;
      const col=g.big?0x50ff9d:[0x58cfff,0xbf69ff,0xff4071,0xffc932][g.tier],r=g.big?7:4+g.tier;
      base(g.x,g.y,0,t*1.8+g.x);shade(r*1.5);
      const h=r+5+sin(t*4+g.x)*2+max(0,sin((g.pop||0)*8.26))*11;
      gem(col,0,0,h,r,r,r*1.52,0,0,0,.48);
      light(col,0,0,h,r*3,.56);
    }
    for(const p of picks){
      if(!visible(p.x,p.y,40))continue;
      base(p.x,p.y,0,-.35);
      if(p.k==='chest'){shade(23);chest();}
      if(p.k==='vial'){
        orb(0xff1e48,0,0,9,7,7,7,0,0,0,.38);rod(steel,0,0,15,3,3,3);
        rod(wood,0,0,19,3,3,1.6);light(0xff294d,0,0,10,21,.55);
      }
      if(p.k==='lure'){
        for(const i of sides){
          box(steel,i*6,0,11,2,2,6);box(0xff2040,i*6,0,4,2,2,2);
        }
        box(steel,0,0,17,8,2,2);light(0x4bdcff,0,0,12,22,.65);
      }
      if(p.k==='shard'){
        gem(0xc868ff,0,0,12,5,5,11,0,.3,t,.62);light(0xbb62ff,0,0,12,19,.55);
      }
      if(p.k==='loot'){
        orb(wood,0,0,9,9,8,9);rod(gold,0,0,16,6,5,2);
        gem(0x86ceff,0,8,10,3,2,4,0,0,0,.74);light(0x50baff,0,0,10,24,.57);
      }
      if(p.k==='gold'){shade(8);rod(gold,0,0,9+sin(t*3+p.x)*2,6,6,1.6,1.35,0,t*4,.45);}
    }
  }

  function tower(x,y,h,r){
    base(x,y,0,.12);
    rod(0x202035,0,0,h/2,r,r,h/2);
    for(const i of [-1,0,1]){
      for(let j=0;j<3;j++){
        const a=i*.79, z=h-25-j*42;
        box(ink,sin(a)*r,cos(a)*r,z,4,3,13,0,0,-a);
        box((j+i)%2?0xe3a455:0xffdf89,sin(a)*(r+3),cos(a)*(r+3),z,1.6,1,9,0,0,-a,.65);
      }
    }
    rod(0x59445a,0,0,h,r*1.15,r*1.15,5);
    cone(0x272443,0,0,h+r*1.55,r*1.27,r*1.27,r*1.58);
    rod(gold,0,0,h+r*3,1.2,1.2,14);
    gem(0xffb44b,0,0,h+r*3+14,3,3,6,0,0,0,.9);
  }

  function title(){
    if(mode===2||failed)return false;
    try{
      if(!gl)init();
      canvas.hidden=false;fx.hidden=true;
      const dpi=min(DPR,Math.sqrt(2300000/(W*H)));
      if(canvas.width!==Math.round(W*dpi))canvas.width=Math.round(W*dpi);
      if(canvas.height!==Math.round(H*dpi))canvas.height=Math.round(H*dpi);
      t=titleStill55?0:gtime;
      pitch=.235;rise=Math.sqrt(1-pitch*pitch);halfH=180;halfW=halfH*W/H;focal=680;
      cameraX=sin(t*.17)*13;cameraY=0;
      biome=[0x101826,0x2b3446,0x604b58,0x736695,1,0x0f2431,0x34536b];
      for(const m of Object.values(meshes))m.count=0;
      base(cameraX,0);
      part('sky',0,0,0,0,1,1,1);
      part('floor',0,0,-2,halfW*4,1250,1);
      const west=-halfW*1.17;
      base(west,-470);box(0x29253d,0,0,32,158,50,36);
      for(let i=-3;i<=3;i++){
        const h=134-abs(i)*23+sin(6*i)*14;
        tower(west+50*i,-465+42*cos(2*i),h,i===0?31:19);
      }
      for(let i=0;i<34;i++){
        const x=(i-17)*halfW*.16,y=-220+107*sin(i*31);
        base(x,y,0,i,.65+.4*sin(i*.74));
        pine(i%8===0);
      }
      for(const i of sides){
        base(i*halfW*.98,80,0,i*.4,1.6);pine(true);
        base(i*halfW*.77,62,0,0,1.3);pine(false);
        for(let j=0;j<9;j++){
          const x=i*(halfW*.95-j*32);
          base(x,72,0,0);
          box(0x26273b,0,0,14,16,10,14);
          box(0x494257,0,0,30,16,12,2);
          box(0x36344d,0,0,39,9,10,8);
        }
        base(i*halfW*.62,148);
        box(slab,0,0,27,10,10,27);
        box(bronze,0,0,54,14,14,4);
        flame(0,0,58,1.5);
        for(let j=0;j<18;j++){
          const ph=(j*1.72+t*.28)%1;
          orb(0xffc069,10*sin(j*72+t)+ph*18,0,67+ph*75,.9,.9,1.2,0,0,0,1);
        }
      }
      const span=halfW*.394, y=261;
      for(const i of sides){
        base(i*span,y);shade(63);
        rod(0x282535,0,0,2,59,54,5);rod(bronze,0,0,7,59,54,1);rod(slab,0,0,9,56,53,2);
        circle(0xdfa65f,45,11.4);
      }
      const stand={x:-span,y,atk:0,facing:1};
      hero(stand,{cls:'rogue',race:'elf',outfit:'crimson'},true);
      base(span,y,11,.8+.06*sin(t),2.08);
      beast(0x94522c,0xc2ff88,.14*sin(t*2),true);
      crown(gold,0x8aff9a,35);
      flush(true);
      return true;
    }catch(err){
      failed=true;hide();setMode(mode);
      if(typeof WebGL2RenderingContext!=='undefined')console.warn('Shadowfall switched to classic rendering.',err);
      return false;
    }
  }

  function begin(cx,cy){
    if(mode===2||failed)return null;
    try{
      if(!gl)init();
      active=true;
      canvas.hidden=fx.hidden=false;
      cameraX=cx;cameraY=cy;t=gtime;
      pitch=mode===0 ? 0.71:.91;
      rise=Math.sqrt(1-pitch*pitch);
      zoom=mode===0?1.09:1;
      const z=ZOOM*zoom;
      halfW=W/(2*z);halfH=H/(2*z);focal=halfH*3.9;
      const dpi=min(DPR,Math.sqrt(3000000/(W*H)));
      const width=Math.round(W*dpi),height=Math.round(H*dpi);
      if(canvas.width!==width||canvas.height!==height){
        canvas.width=width;canvas.height=height;
      }
      // Project the transparent spell layer with the same ground-plane homography as the meshes.
      const fw=W*1.38,fh=H*2, res=min(DPR,Math.sqrt(3800000/(fw*fh)));
      if(fx.width!==Math.ceil(fw*res)||fx.height!==Math.ceil(fh*res)){
        fx.width=Math.ceil(fw*res);fx.height=Math.ceil(fh*res);
      }
      const style=fx.style;
      style.width=fw+'px';style.height=fh+'px';style.left=(W-fw)/2+'px';style.top=(H-fh)/2+'px';
      style.transform='matrix3d(1,0,0,0, 0,'+pitch+',0,'+(-rise/(focal*z))+', 0,0,1,0, 0,0,0,1)';
      overlay.resetTransform();overlay.clearRect(0,0,fx.width,fx.height);
      overlay.setTransform(z*res,0,0,z*res,fx.width/2-cx*z*res,fx.height/2-cy*z*res);
      biome=biomes[G.map]||biomes.forest;
      for(const m of Object.values(meshes))m.count=0;
      base(cx,cy);part('floor',0,0,0,0,halfW*1.5,halfH*2.1,1);
      if(G.town)town();
      else {
        scatter();
        for(const o of obCollect(cx,cy,halfW*1.32,halfH*2))if(visible(o.x,o.y,125))prop(o);
      }
      companions();
      loot();
      for(const e of enemies)enemy(e);
      for(const body of corpses){
        const f=body.t/body.d;
        if(f>=1||!visible(body.x,body.y,100))continue;
        const r=eSz(body.k)*body.sc;
        enemy({type:body.k,x:body.x,y:body.y,sc:body.sc*(1-f),flash:f<.1});
        base(body.x,body.y);
        for(let j=0;j<7;j++){
          const a=j*2.4+body.sd;
          gem(ETYPES[body.k].puff||ink,cos(a)*r*f*.5,sin(a)*r*f*.5,r*f*(.6+sin(j)*.3),2*(1-f),2*(1-f),4*(1-f),a,0,t,.36);
        }
      }
      for(const m of minions)if(MotionCompletion.minionVisible(m))enemy(m,true);
      for(const n of G.npcs||[])if(visible(n.x,n.y,80))npc(n);
      if(state!=='dying'||G.dyingT>1.36)hero(P,G);
      flush();
      return overlay;
    }catch(err){
      failed=true;hide();setMode(mode);
      if(typeof WebGL2RenderingContext!=='undefined')console.warn('Shadowfall switched to classic rendering.',err);
      return null;
    }
  }
  return {title,begin,hide,screen,visible,setMode,cycle,get active(){return active;},
    get vertical(){return active?pitch:1;},get camera(){return modes[mode];}};
})();
