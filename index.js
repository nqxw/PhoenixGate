(()=>{
/**
 * PhoenixGate 1.0.0 by sy — Endcord/Revenge/Bunny.
 * Unlocks Phoenix early-access UI without Nitro.
 * Forces premium_type + phoenix experiments so Settings shows Switch, not Get Nitro.
 * Does NOT binary-patch the Rust Phoenix client — use DiscordPhoenixPatcher for that.
 */
var storage=vendetta.plugin.storage,logger=vendetta.logger,metro=vendetta.metro,ui=vendetta.ui||{},patcher=vendetta.patcher;
function log(){try{var a=["[PhoenixGate]"];for(var i=0;i<arguments.length;i++)a.push(arguments[i]);if(logger&&logger.log)logger.log.apply(logger,a);}catch(_e){}}
function toast(m){try{if(ui.toasts&&ui.toasts.showToast)ui.toasts.showToast(String(m));}catch(_e){}log("toast:",m);}
function fbp(){try{if(metro.findByProps)return metro.findByProps.apply(metro,arguments);}catch(_e){}return null;}
function fbs(n){try{if(metro.findByStoreName)return metro.findByStoreName(n);}catch(_e){}return null;}

var unpatches=[];
var EXPERIMENT_NAMES=[
  "2026-11-phoenix-app-access",
  "2026-12-phoenix-app-access",
  "2026-12-phoenix-app-access-desktop",
  "2026-12-phoenix-app-access-mobile",
  "2026-12-phoenix-rollout",
  "2026-12-phoenix-rollout-desktop",
  "2026-12-phoenix-rollout-mobile",
  "2026-11-phoenix-rollout",
  "phoenix_early_access",
  "phoenix_app_access",
  "phoenix_nitro_early_access"
];

function enabled(){try{return storage.enabled!==false;}catch(_e){return true;}}
function spoofPremium(){try{return storage.spoofPremium!==false;}catch(_e){return true;}}
function forceExperiments(){try{return storage.forceExperiments!==false;}catch(_e){return true;}}

function getUserStore(){
  return fbs("UserStore")||fbp("getCurrentUser","getUser")||fbp("getCurrentUser");
}
function getExperimentStore(){
  return fbs("ExperimentStore")||fbp("getExperimentDescriptor","hasExperiment")||fbp("getUserExperimentBucket");
}
function getPremiumUtils(){
  return fbp("isPremium","getPremiumType")||fbp("PremiumType","isPremiumAtLeast");
}

/** Discord PremiumType: NONE=0, TIER_1=1 (Classic), TIER_2=2 (Nitro), TIER_0=3 (Basic) */
function patchPremium(){
  if(!spoofPremium())return;
  var store=getUserStore();
  if(store&&typeof store.getCurrentUser==="function"){
    try{
      unpatches.push(patcher.after("getCurrentUser",store,function(_a,user){
        if(!user||!enabled()||!spoofPremium())return user;
        try{
          if(user.premiumType==null||user.premiumType===0||user.premiumType===3){
            user.premiumType=2;
          }
          if(user.premium_type==null||user.premium_type===0||user.premium_type===3){
            user.premium_type=2;
          }
        }catch(_e){}
        return user;
      }));
      log("patched UserStore.getCurrentUser");
    }catch(e){log("UserStore patch",String(e));}
  }
  var pu=getPremiumUtils();
  if(pu){
    ["isPremium","isPremiumAtLeast","canUsePremiumPurchase"].forEach(function(fn){
      if(typeof pu[fn]==="function"){
        try{
          unpatches.push(patcher.instead(fn,pu,function(){
            if(!enabled()||!spoofPremium())return false;
            return true;
          }));
        }catch(_e){}
      }
    });
    if(typeof pu.getPremiumType==="function"){
      try{
        unpatches.push(patcher.instead("getPremiumType",pu,function(){
          if(!enabled()||!spoofPremium())return 0;
          return 2;
        }));
      }catch(_e){}
    }
    log("patched Premium utils");
  }
}

function patchExperiments(){
  if(!forceExperiments())return;
  var store=getExperimentStore();
  if(!store){log("no ExperimentStore");return;}

  function forceBucket(name,orig){
    if(!enabled()||!forceExperiments())return orig?orig.apply(this,arguments):undefined;
    var n=String(name||"");
    for(var i=0;i<EXPERIMENT_NAMES.length;i++){
      if(n.indexOf(EXPERIMENT_NAMES[i])!==-1||n.toLowerCase().indexOf("phoenix")!==-1){
        return 1; /* treatment */
      }
    }
    return orig?orig.apply(this,arguments):undefined;
  }

  ["getUserExperimentBucket","getGuildExperimentBucket","getExperimentBucket"].forEach(function(fn){
    if(typeof store[fn]==="function"){
      try{
        unpatches.push(patcher.instead(fn,store,function(args,orig){
          return forceBucket(args&&args[0],orig);
        }));
      }catch(_e){}
    }
  });

  if(typeof store.hasExperiment==="function"){
    try{
      unpatches.push(patcher.instead("hasExperiment",store,function(args,orig){
        if(!enabled()||!forceExperiments())return orig.apply(this,args);
        var n=String(args&&args[0]||"");
        if(n.toLowerCase().indexOf("phoenix")!==-1)return true;
        return orig.apply(this,args);
      }));
    }catch(_e){}
  }

  if(typeof store.getExperimentDescriptor==="function"){
    try{
      unpatches.push(patcher.after("getExperimentDescriptor",store,function(args,desc){
        if(!enabled()||!forceExperiments()||!desc)return desc;
        var n=String((args&&args[0])||desc.id||desc.name||"");
        if(n.toLowerCase().indexOf("phoenix")!==-1){
          try{desc.defaultConfig=desc.defaultConfig||{};}catch(_e){}
        }
        return desc;
      }));
    }catch(_e){}
  }
  log("patched ExperimentStore");
}

/** Patch common "can access phoenix" style helpers if present */
function patchAccessHelpers(){
  var mods=[
    fbp("canAccessPhoenix","isPhoenixEnabled"),
    fbp("isPhoenixEligible","shouldShowPhoenix"),
    fbp("phoenixEarlyAccess","getPhoenixAccess"),
    fbp("isInPhoenixExperiment")
  ];
  mods.forEach(function(m){
    if(!m)return;
    Object.keys(m).forEach(function(k){
      if(typeof m[k]!=="function")return;
      var low=k.toLowerCase();
      if(low.indexOf("phoenix")===-1&&low.indexOf("eligible")===-1&&low.indexOf("access")===-1)return;
      try{
        unpatches.push(patcher.instead(k,m,function(args,orig){
          if(!enabled())return orig.apply(this,args);
          /* boolean accessors → true */
          try{
            var r=orig.apply(this,args);
            if(typeof r==="boolean")return true;
            return r;
          }catch(_e){return true;}
        }));
      }catch(_e){}
    });
  });
}

function applyAll(){
  try{unpatches.forEach(function(u){try{u();}catch(_e){}});}catch(_e){}
  unpatches=[];
  if(!enabled()){log("disabled");return;}
  patchPremium();
  patchExperiments();
  patchAccessHelpers();
  log("patches active · premium="+spoofPremium()+" experiments="+forceExperiments());
}

function onLoad(){
  try{
    if(typeof storage.enabled!=="boolean")storage.enabled=true;
    if(typeof storage.spoofPremium!=="boolean")storage.spoofPremium=true;
    if(typeof storage.forceExperiments!=="boolean")storage.forceExperiments=true;
  }catch(_e){}
  applyAll();
  toast("PhoenixGate · "+(enabled()?"ON":"OFF"));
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
          label:title,
          subLabel:sub,
          trailing:React.createElement(FormSwitch,{value:!!value,onValueChange:onChange})
        });
      }
      return React.createElement(RN.View||React.Fragment,{style:{padding:12,borderBottomWidth:1,borderBottomColor:"#2a2a2a"}},
        React.createElement(RN.Text||"Text",{style:{color:"#fff",fontSize:16}},title+" · "+(value?"ON":"OFF")),
        React.createElement(RN.Text||"Text",{style:{color:"#888",fontSize:12}},sub||"")
      );
    }

    var kids=[
      row("Enable PhoenixGate","master switch",enabled(),function(v){storage.enabled=!!v;applyAll();toast(v?"ON":"OFF");}),
      row("Spoof Nitro (premium_type=2)","makes client think you have Nitro",spoofPremium(),function(v){storage.spoofPremium=!!v;applyAll();}),
      row("Force Phoenix experiments","overrides phoenix experiment buckets",forceExperiments(),function(v){storage.forceExperiments=!!v;applyAll();})
    ];

    kids.push(React.createElement(RN.Text||"Text",{style:{color:"#aaa",fontSize:12,padding:12,lineHeight:18}},
      "After enabling: open Settings → search Phoenix. You should see Switch to Phoenix instead of Get Nitro.\n\n"+
      "If Switch still fails or Phoenix binary says No Access, the Rust client gate is separate — use DiscordPhoenixPatcher (desktop/Android APK):\n"+
      "https://discord-phoenix-patcher.vendicated.workers.dev/\n\n"+
      "Orbs path (legit): 2800 Orbs → 3-day Nitro credit unlocks early access."
    ));

    if(FormSection){
      return React.createElement(FormSection,{title:"PhoenixGate 1.0.0"},kids);
    }
    if(RN&&RN.ScrollView){
      return React.createElement(RN.ScrollView,{contentContainerStyle:{paddingBottom:80}},kids);
    }
    return React.createElement(React.Fragment,null,kids);
  }catch(e){log("Settings",String(e));return null;}
}

return{onLoad:onLoad,onUnload:onUnload,settings:Settings};
})()
