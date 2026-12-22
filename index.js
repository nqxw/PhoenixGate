(()=>{
/**
 * PhoenixGate 1.2.0 — classic RN stays alive.
 * Intercepts Switch / launch-preference writes so the process never restarts into Phoenix binary.
 * Forces premium + every phoenix experiment still visible from classic.
 * Native No Access cannot be patched from JS; this keeps you off that screen.
 */
var storage=vendetta.plugin.storage,logger=vendetta.logger,metro=vendetta.metro,ui=vendetta.ui||{},patcher=vendetta.patcher;
function log(){try{var a=["[PhoenixGate]"];for(var i=0;i<arguments.length;i++)a.push(arguments[i]);if(logger&&logger.log)logger.log.apply(logger,a);}catch(_e){}}
function toast(m){try{if(ui.toasts&&ui.toasts.showToast)ui.toasts.showToast(String(m));}catch(_e){}log("toast:",m);}
function fbp(){try{if(metro.findByProps)return metro.findByProps.apply(metro,arguments);}catch(_e){}return null;}
function fbs(n){try{if(metro.findByStoreName)return metro.findByStoreName(n);}catch(_e){}return null;}
function findByDisplayName(n){try{if(metro.findByDisplayName)return metro.findByDisplayName(n);}catch(_e){}return null;}

var unpatches=[];
var EXPERIMENT_NAMES=[
  "2026-11-phoenix-app-access","2026-12-phoenix-app-access","2026-12-phoenix-app-access-desktop",
  "2026-12-phoenix-app-access-mobile","2026-12-phoenix-rollout","2026-12-phoenix-rollout-desktop",
  "2026-12-phoenix-rollout-mobile","2026-11-phoenix-rollout","phoenix_early_access","phoenix_app_access",
  "phoenix_nitro_early_access","2026-12-phoenix-ui","phoenix_desktop_access","phoenix_mobile_access"
];
var SWITCH_KEYS=["switchToPhoenix","launchPhoenix","setPhoenixEnabled","enablePhoenix","startPhoenix",
  "openPhoenix","goToPhoenix","activatePhoenix","setLaunchPhoenix","setPhoenixLaunch","launchOnPhoenix",
  "setPreferredClient","setClientMode","switchClient","setUsePhoenix"];

function enabled(){try{return storage.enabled!==false;}catch(_e){return true;}}
function spoofPremium(){try{return storage.spoofPremium!==false;}catch(_e){return true;}}
function forceExperiments(){try{return storage.forceExperiments!==false;}catch(_e){return true;}}
function blockSwitch(){try{return storage.blockSwitch!==false;}catch(_e){return true;}}
function holdClassic(){try{return storage.holdClassic!==false;}catch(_e){return true;}}

function getUserStore(){return fbs("UserStore")||fbp("getCurrentUser","getUser")||fbp("getCurrentUser");}
function getExperimentStore(){return fbs("ExperimentStore")||fbp("getExperimentDescriptor","hasExperiment")||fbp("getUserExperimentBucket");}
function getPremiumUtils(){return fbp("isPremium","getPremiumType")||fbp("PremiumType","isPremiumAtLeast");}

function isPhoenixName(n){
  n=String(n||"").toLowerCase();
  if(n.indexOf("phoenix")!==-1)return true;
  for(var i=0;i<EXPERIMENT_NAMES.length;i++)if(n.indexOf(EXPERIMENT_NAMES[i].toLowerCase())!==-1)return true;
  return false;
}
function isSwitchName(n){
  n=String(n||"");
  var low=n.toLowerCase();
  for(var i=0;i<SWITCH_KEYS.length;i++)if(low===SWITCH_KEYS[i].toLowerCase()||low.indexOf(SWITCH_KEYS[i].toLowerCase())!==-1)return true;
  if(low.indexOf("phoenix")!==-1&&(low.indexOf("switch")!==-1||low.indexOf("launch")!==-1||low.indexOf("enable")!==-1||low.indexOf("start")!==-1||low.indexOf("open")!==-1||low.indexOf("activate")!==-1||low.indexOf("prefer")!==-1))return true;
  return false;
}

function patchPremium(){
  if(!spoofPremium())return;
  var store=getUserStore();
  if(store&&typeof store.getCurrentUser==="function"){
    try{
      unpatches.push(patcher.after("getCurrentUser",store,function(_a,user){
        if(!user||!enabled()||!spoofPremium())return user;
        try{
          if(user.premiumType==null||user.premiumType===0||user.premiumType===3)user.premiumType=2;
          if(user.premium_type==null||user.premium_type===0||user.premium_type===3)user.premium_type=2;
          if(user.flags!=null){try{user.flags=user.flags|256;}catch(_e){}}
        }catch(_e){}
        return user;
      }));
      log("UserStore.getCurrentUser");
    }catch(e){log("UserStore",String(e));}
  }
  var pu=getPremiumUtils();
  if(pu){
    ["isPremium","isPremiumAtLeast","canUsePremiumPurchase","canUsePremiumCustomization"].forEach(function(fn){
      if(typeof pu[fn]==="function"){
        try{unpatches.push(patcher.instead(fn,pu,function(){return !!(enabled()&&spoofPremium());}));}catch(_e){}
      }
    });
    if(typeof pu.getPremiumType==="function"){
      try{unpatches.push(patcher.instead("getPremiumType",pu,function(){return (enabled()&&spoofPremium())?2:0;}));}catch(_e){}
    }
    log("Premium utils");
  }
}

function patchExperiments(){
  if(!forceExperiments())return;
  var store=getExperimentStore();
  if(!store){log("no ExperimentStore");return;}
  function forceBucket(name,orig,args){
    if(!enabled()||!forceExperiments())return orig?orig.apply(this,args):undefined;
    if(isPhoenixName(name))return 1;
    return orig?orig.apply(this,args):undefined;
  }
  ["getUserExperimentBucket","getGuildExperimentBucket","getExperimentBucket","getRegisteredExperiments"].forEach(function(fn){
    if(typeof store[fn]==="function"){
      try{
        unpatches.push(patcher.instead(fn,store,function(args,orig){
          if(fn==="getRegisteredExperiments"){
            var r=orig.apply(this,args);
            return r;
          }
          return forceBucket(args&&args[0],orig,args);
        }));
      }catch(_e){}
    }
  });
  if(typeof store.hasExperiment==="function"){
    try{
      unpatches.push(patcher.instead("hasExperiment",store,function(args,orig){
        if(!enabled()||!forceExperiments())return orig.apply(this,args);
        if(isPhoenixName(args&&args[0]))return true;
        return orig.apply(this,args);
      }));
    }catch(_e){}
  }
  if(typeof store.getExperimentDescriptor==="function"){
    try{
      unpatches.push(patcher.after("getExperimentDescriptor",store,function(args,desc){
        if(!enabled()||!forceExperiments()||!desc)return desc;
        try{
          if(isPhoenixName(args&&args[0])||isPhoenixName(desc.id)||isPhoenixName(desc.name)){
            desc.bucket=1;desc.assignment=1;
            if(desc.treatmentId!=null)desc.treatmentId=1;
          }
        }catch(_e){}
        return desc;
      }));
    }catch(_e){}
  }
  log("ExperimentStore");
}

function patchAccessHelpers(){
  var mods=[
    fbp("canAccessPhoenix","isPhoenixEnabled"),
    fbp("isPhoenixEligible","shouldShowPhoenix"),
    fbp("phoenixEarlyAccess","getPhoenixAccess"),
    fbp("isInPhoenixExperiment"),
    fbp("hasPhoenixAccess"),
    fbp("isPhoenixAvailable")
  ];
  mods.forEach(function(m){
    if(!m)return;
    Object.keys(m).forEach(function(k){
      if(typeof m[k]!=="function")return;
      var low=k.toLowerCase();
      if(low.indexOf("phoenix")===-1&&low.indexOf("eligible")===-1&&low.indexOf("access")===-1)return;
      if(isSwitchName(k)&&blockSwitch()){
        try{
          unpatches.push(patcher.instead(k,m,function(){
            if(!enabled()||!blockSwitch())return;
            toast("PhoenixGate: switch blocked · classic stays");
            return false;
          }));
        }catch(_e){}
        return;
      }
      try{
        unpatches.push(patcher.instead(k,m,function(args,orig){
          if(!enabled())return orig.apply(this,args);
          try{var r=orig.apply(this,args);if(typeof r==="boolean")return true;return r;}catch(_e){return true;}
        }));
      }catch(_e){}
    });
  });
}

function patchSwitchActions(){
  if(!blockSwitch()&&!holdClassic())return;
  var candidates=[
    fbp("switchToPhoenix"),
    fbp("launchPhoenix"),
    fbp("setPhoenixEnabled"),
    fbp("enablePhoenix"),
    fbp("setLaunchPreference"),
    fbp("setPreferredClient"),
    fbp("NativeModules"),
    fbp("DiscordNative"),
    fbp("restartApp","reloadApp"),
    fbp("BundleUpdaterManager"),
    fbp("NativeAppModule")
  ];
  candidates.forEach(function(m){
    if(!m)return;
    Object.keys(m).forEach(function(k){
      if(typeof m[k]!=="function")return;
      if(!isSwitchName(k)&&k.toLowerCase().indexOf("restart")===-1&&k.toLowerCase().indexOf("reload")===-1)return;
      try{
        unpatches.push(patcher.instead(k,m,function(args,orig){
          if(!enabled())return orig.apply(this,args);
          if(blockSwitch()||holdClassic()){
            log("blocked",k);
            toast("held in classic · native switch blocked");
            return undefined;
          }
          return orig.apply(this,args);
        }));
      }catch(_e){}
    });
  });

  // NativeModules deep scan (Android)
  try{
    var NM=fbp("NativeModules")||(metro.common&&metro.common.ReactNative&&metro.common.ReactNative.NativeModules);
    if(NM){
      Object.keys(NM).forEach(function(modName){
        var mod=NM[modName];
        if(!mod||typeof mod!=="object")return;
        Object.keys(mod).forEach(function(k){
          if(typeof mod[k]!=="function")return;
          if(!isSwitchName(k)&&String(k).toLowerCase().indexOf("phoenix")===-1)return;
          try{
            unpatches.push(patcher.instead(k,mod,function(args,orig){
              if(!enabled()||!(blockSwitch()||holdClassic()))return orig.apply(this,args);
              log("NM blocked",modName+"."+k);
              toast("native bridge blocked · classic holds");
              return undefined;
            }));
          }catch(_e){}
        });
      });
    }
  }catch(e){log("NM scan",String(e));}

  // Flux / dispatcher actions that trigger switch
  try{
    var Flux=fbp("dispatch","subscribe")||fbs("Dispatcher")||fbp("dirtyDispatch");
    if(Flux&&typeof Flux.dispatch==="function"){
      unpatches.push(patcher.instead("dispatch",Flux,function(args,orig){
        if(!enabled()||!(blockSwitch()||holdClassic()))return orig.apply(this,args);
        var a=args&&args[0];
        var t=a&&(a.type||a.action||"");
        var s=String(t).toLowerCase();
        if(s.indexOf("phoenix")!==-1&&(s.indexOf("switch")!==-1||s.indexOf("launch")!==-1||s.indexOf("enable")!==-1||s.indexOf("prefer")!==-1||s.indexOf("restart")!==-1)){
          log("dispatch blocked",t);
          toast("flux switch blocked");
          return undefined;
        }
        return orig.apply(this,args);
      }));
      log("Flux.dispatch");
    }
  }catch(e){log("Flux",String(e));}
}

function patchSettingsNavigation(){
  // catch settings rows / buttons that navigate to switch
  try{
    var Nav=fbp("push","pop","replace")||fbp("navigate","goBack");
    if(Nav){
      ["push","replace","navigate"].forEach(function(fn){
        if(typeof Nav[fn]!=="function")return;
        try{
          unpatches.push(patcher.instead(fn,Nav,function(args,orig){
            if(!enabled()||!(blockSwitch()||holdClassic()))return orig.apply(this,args);
            var route=args&&args[0];
            var name=typeof route==="string"?route:(route&&(route.name||route.routeName||route.key||""));
            var s=String(name).toLowerCase();
            if(s.indexOf("phoenix")!==-1&&(s.indexOf("switch")!==-1||s.indexOf("launch")!==-1||s.indexOf("enable")!==-1)){
              log("nav blocked",name);
              toast("navigation to Phoenix switch blocked");
              return undefined;
            }
            return orig.apply(this,args);
          }));
        }catch(_e){}
      });
    }
  }catch(e){log("Nav",String(e));}
}

function applyAll(){
  try{unpatches.forEach(function(u){try{u();}catch(_e){}});}catch(_e){}
  unpatches=[];
  if(!enabled()){log("disabled");return;}
  patchPremium();
  patchExperiments();
  patchAccessHelpers();
  patchSwitchActions();
  patchSettingsNavigation();
  log("active · premium="+spoofPremium()+" exp="+forceExperiments()+" blockSwitch="+blockSwitch()+" hold="+holdClassic());
}

function onLoad(){
  try{
    if(typeof storage.enabled!=="boolean")storage.enabled=true;
    if(typeof storage.spoofPremium!=="boolean")storage.spoofPremium=true;
    if(typeof storage.forceExperiments!=="boolean")storage.forceExperiments=true;
    if(typeof storage.blockSwitch!=="boolean")storage.blockSwitch=true;
    if(typeof storage.holdClassic!=="boolean")storage.holdClassic=true;
  }catch(_e){}
  applyAll();
  toast("PhoenixGate 1.2 · classic held");
}

function onUnload(){
  try{unpatches.forEach(function(u){try{u();}catch(_e){}});}catch(_e){}
  unpatches=[];
}

function Settings(){
  try{
    var React=(metro.common&&metro.common.React)||fbp("useState","createElement");
    var RN=(ui.components&&ui.components.General)||(metro.common&&metro.common.ReactNative)||fbp("View","Text","ScrollView");
    if(!React||!React.createElement)return null;
    var Forms=fbp("FormSection","FormRow","FormSwitch")||{};
    var FormRow=Forms.FormRow,FormSwitch=Forms.FormSwitch,FormSection=Forms.FormSection;

    function row(title,sub,value,onChange){
      if(FormRow&&FormSwitch){
        return React.createElement(FormRow,{
          label:title,subLabel:sub,
          trailing:React.createElement(FormSwitch,{value:!!value,onValueChange:onChange})
        });
      }
      return React.createElement(RN.View||React.Fragment,{style:{padding:12,borderBottomWidth:1,borderBottomColor:"#2a2a2a"}},
        React.createElement(RN.Text||"Text",{style:{color:"#fff",fontSize:16}},title+" · "+(value?"ON":"OFF")),
        React.createElement(RN.Text||"Text",{style:{color:"#888",fontSize:12}},sub||"")
      );
    }

    var kids=[
      row("Enable PhoenixGate","all patches",enabled(),function(v){storage.enabled=!!v;applyAll();toast(v?"ON":"OFF");}),
      row("Spoof Nitro (premium_type=2)","Settings shows Switch not Get Nitro",spoofPremium(),function(v){storage.spoofPremium=!!v;applyAll();}),
      row("Force Phoenix experiments","treatment for phoenix_*",forceExperiments(),function(v){storage.forceExperiments=!!v;applyAll();}),
      row("Block Switch to Phoenix","intercept switch / launch actions",blockSwitch(),function(v){storage.blockSwitch=!!v;applyAll();}),
      row("Hold classic runtime","block restart into native Phoenix",holdClassic(),function(v){storage.holdClassic=!!v;applyAll();})
    ];

    kids.push(React.createElement(RN.Text||"Text",{style:{color:"#7f7",fontSize:13,padding:12,lineHeight:18}},
      "1.2 holds the classic JS process. Switch / native-bridge / flux / nav that would leave RN are intercepted."
    ));
    kids.push(React.createElement(RN.Text||"Text",{style:{color:"#aaa",fontSize:12,padding:12,lineHeight:18}},
      "This does not run the Rust Phoenix UI inside classic. It keeps you off the No Access screen by never leaving RN.\n\n"+
      "Real Phoenix binary (full native client):\n"+
      "https://discord-phoenix-patcher.vendicated.workers.dev/\n"+
      "or https://mantikafasi.github.io/phoenix-unlock/"
    ));

    if(FormSection)return React.createElement(FormSection,{title:"PhoenixGate 1.2.0"},kids);
    if(RN&&RN.ScrollView)return React.createElement(RN.ScrollView,{contentContainerStyle:{paddingBottom:80}},kids);
    return React.createElement(React.Fragment,null,kids);
  }catch(e){log("Settings",String(e));return null;}
}

return{onLoad:onLoad,onUnload:onUnload,settings:Settings};
})()
