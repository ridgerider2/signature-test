let purpleUntil=0;
let thresholdStarted=null, dialReached=false, recoveryReminder=false;
function resetThresholdUI(){thresholdStarted=null;dialReached=false;recoveryReminder=false;$("dialCenter").classList.add("percentOnly");$("thresholdElapsed").textContent="00:00";}
function thresholdClock(){return simulation?records.length:Date.now()/1000;}
// Xert What's My Signature Companion — personal client, PKCE, Bluetooth Cycling Power Service
let CLIENT_ID = sessionStorage.getItem("xert_hosted_client") || localStorage.getItem("xert_confirmed_client") || "";
const API = "https://www.xertonline.com";
const REDIRECT = location.origin + location.pathname.replace(/index\.html$/, "");
const SCOPES = "profile activities:read activities:write fitness:write training:read";
const $ = id => document.getElementById(id);
const enc = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = n => enc(crypto.getRandomValues(new Uint8Array(n)));
let EngineClass = null, resetting = false, signatureUploading = false;
const acceptedRides = new Set();
function acceptedRide(t){return acceptedRides.has(t)||localStorage.getItem("xert_accepted_"+t)==="1";}
function markAccepted(t){acceptedRides.add(t);try{localStorage.setItem("xert_accepted_"+t,"1");}catch(e){} $("applyYes").disabled=$("applyNo").disabled=$("testUpload").disabled=true;}
let token = null
  , refreshToken = null
  , expiresAt = 0
  , engine = null
  , device = null
  , characteristic = null;
let running = false
  , phase = "WARMUP"
  , lastSecond = 0
  , lastWatts = 0
  , latestWatts = 0
  , latestHR = null
  , tickTimer = null;
let records = []
  , marks = []
  , lastResult = null
  , raised = 0
  , applySignature = false
  , fitBlob = null;

function say(s) {
    $("status").textContent = simulation && !/stopped:|unavailable:|cannot be exported/i.test(s) ? "" : s
}
function conn(s) {
    $("connection").textContent = s
}
function showNum(id, v, suffix="") {
    $(id).textContent = (v == null || !Number.isFinite(Number(v))) ? "—" : Math.round(v) + suffix;
}
function setPhase(p) {
    const changed=phase!==p; phase = p;
    if(changed){resetThresholdUI();say("");$("effortNote").textContent="";$("effortNote").hidden=true;}
    if(changed){const el=$("phaseTitle");el.classList.remove("phaseFlash");void el.offsetWidth;el.classList.add("phaseFlash");}
    $("thresholdHelp").classList.add("hidden");
    $("prelimHint").classList.add("hidden");
    $("tpMetric").classList.toggle("focus",p==="TP_TEST");
    $("tpMetric").classList.remove("raising");
    $("dialTP").classList.remove("raising");
    $("effortPanel").classList.toggle("hidden",p!=="TP_TEST");
    $("skipHint").classList.add("hidden");
    if(p!=="TP_TEST") $("dialValue").textContent="—";
    const names = {
        WARMUP: ["Warm-up", "Ride easily while you get settled. When ready, begin the ten-minute lower-threshold assessment."],
        LTP_TEST: ["Lower threshold test", "Over the next ten minutes, gradually increase to the hardest effort at which you can still talk comfortably without gasping. Hold it steady for the final three minutes. The test advances automatically when successful. Talk to your handlebar or recite song lyrics if that helps. 🙂"],
        PEAK_TEST: ["Peak power sprints", "Complete five all-out five-second sprints, with a couple of minutes of recovery between efforts. After the final sprint, continue to the threshold test."],
        TP_TEST: ["Threshold power test", "Ride hard enough to fill the effort dial. Keep TP value increasing until you can't. When dial turns purple and TP increases (clang = W bump), push as long as you can. Partially recover and repeat if you have more to give. Stop for unusual symptoms such as chest pain or dizziness."],
        COOLDOWN: ["Cool-down", "Ride easily. Review your signature and choose whether to apply it when uploading to Xert."]
    };
    $("phaseTitle").textContent = names[p]?.[0] || p;
    $("instructions").textContent = names[p]?.[1] || "";
    ["WARMUP", "LTP_TEST", "PEAK_TEST", "TP_TEST", "COOLDOWN"].forEach( (v, i) => $("ph" + i).classList.toggle("active", v === p));
    $("phaseState").textContent = p;
    $("next").disabled = !running;
}
async function api(path, opts={}) {
    await ensureToken();
    const res = await fetch(API + path, {
        ...opts,
        headers: {
            ...(opts.headers || {}),
            Authorization: `Bearer ${token}`
        }
    });
    const data = await res.json().catch( () => ({}));
    if (!res.ok)
        throw new Error(data.message || data.error || `Xert API ${res.status}`);
    return data;
}
async function ensureToken() {
    if (token && Date.now() < expiresAt - 60000)
        return;
    if (!refreshToken)
        throw new Error("Connect to Xert first.");
    const body = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: CLIENT_ID,
        refresh_token: refreshToken
    });
    const r = await fetch(API + "/oauth/token", {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded"
        },
        body
    });
    const d = await r.json();
    if (!r.ok)
        throw new Error(d.error || "Xert token refresh failed");
    saveToken(d);
}
function saveToken(d) {
    token = d.access_token;
    refreshToken = d.refresh_token;
    expiresAt = Date.now() + (d.expires_in || 3600) * 1000;
    sessionStorage.setItem("xert_hosted_tokens", JSON.stringify({
        token,
        refreshToken,
        expiresAt
    }));
}
function connectionError(message="") {
    $("connectionError").textContent = message ? " · " + message : "";
    if(message) { conn("Not connected"); $("connectStatus").textContent=""; }
}
async function login() {
    connectionError();
    CLIENT_ID = $("hostClient").value.trim(); if(!/^xa_[A-Za-z0-9]+$/.test(CLIENT_ID)){connectionError("Enter your My App ID beginning with xa_, not the xk_ Client Key.");return;} if(CLIENT_ID!==localStorage.getItem("xert_confirmed_client")){sessionStorage.removeItem("xert_hosted_tokens");} sessionStorage.setItem("xert_hosted_client",CLIENT_ID);
    const verifier = random(48)
      , challenge = enc(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))
      , state = random(24);
    sessionStorage.setItem("xert_pkce", JSON.stringify({
        verifier,
        state
    }));
    const u = new URL(API + "/oauth/authorize");
    Object.entries({
        client_id: CLIENT_ID,
        redirect_uri: REDIRECT,
        response_type: "code",
        state,
        scope: SCOPES,
        code_challenge: challenge,
        code_challenge_method: "S256"
    }).forEach( ([k,v]) => u.searchParams.set(k, v));
    location.href = u.href;
}
async function callback() {
    const q = new URLSearchParams(location.search)
      , code = q.get("code")
      , err = q.get("error");
    if (!code && !err)
        return;
    history.replaceState({}, "", REDIRECT);
    if (err)
        throw new Error("Xert authorization was not approved: " + err);
    const saved = JSON.parse(sessionStorage.getItem("xert_pkce") || "null");
    if (!saved || saved.state !== q.get("state"))
        throw new Error("Authorization state check failed. Please reconnect.");
    sessionStorage.removeItem("xert_pkce");
    const body = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: CLIENT_ID,
        code,
        redirect_uri: REDIRECT,
        code_verifier: saved.verifier
    });
    const r = await fetch(API + "/oauth/token", {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded"
        },
        body
    })
      , d = await r.json();
    if (!r.ok)
        throw new Error(d.error || "Could not exchange Xert authorization code.");
    saveToken(d);
    await connected();
}
async function connected() {
    connectionError();
    conn("Connecting to Xert…");
    $("connectStatus").textContent = "";
    $("bleConnect").disabled = simulation || !navigator.bluetooth;
    $("disconnect").disabled = false;
    await ensureToken();
    const sdkInfo = await api("/oauth/v2/sdk");
    const {default: loadXert} = await import(sdkInfo.url);
    const xert = await loadXert();
    EngineClass = xert.WmsigEngine;
    if(!simulation) engine = new EngineClass();
    localStorage.setItem("xert_confirmed_client", CLIENT_ID);
    $("hostConfig").hidden = true;
    conn("Xert connected");
    $("connectStatus").textContent = simulation ? "Ready to begin demonstration. No connections required." : characteristic ? "Ready to start ride." : "Pair your power meter.";
    $("start").disabled = simulation ? running || records.length > 0 : !characteristic;
    say("");
}
async function connectBLE() {
    if (!navigator.bluetooth)
        throw new Error("Web Bluetooth is unavailable. Use Chrome or Edge on a supported desktop or Android device.");
    device = await navigator.bluetooth.requestDevice({
        filters: [{
            services: ["cycling_power"]
        }],
        optionalServices: ["heart_rate"]
    });
    device.addEventListener("gattserverdisconnected", () => {
        characteristic = null;
        $("bleConnect").disabled = simulation || !navigator.bluetooth;
        if(running && !simulation){running=false;clearInterval(tickTimer);saveRide();}
        $("deviceName").textContent = "Power meter disconnected";
        $("start").disabled = true;
        say("Power meter disconnected. Stop the test safely.");
    }
    );
    const server = await device.gatt.connect()
      , service = await server.getPrimaryService("cycling_power");
    characteristic = await service.getCharacteristic("cycling_power_measurement");
    await characteristic.startNotifications();
    characteristic.addEventListener("characteristicvaluechanged", onPower);
    $("deviceName").textContent = device.name || "Bluetooth power meter";
    $("bleConnect").disabled = true;
    $("start").disabled = !engine;
    $("connectStatus").textContent="Ready to start ride."; say("");
}
let powerTime=0;
function onPower(e) {
    const v = e.target.value
      , flags = v.getUint16(0, true);
    if(simulation)return;
    latestWatts = v.getInt16(2, true); powerTime=Date.now();
    if (flags & 1) {/* pedal balance field follows power; not needed */
    }
    $("livePower").textContent = Math.max(0, latestWatts) + " W";
}
function recordSecond() {
    const t = simulation ? simEpoch + records.length : Math.floor(Date.now() / 1000)
      , watts = Math.max(0, Math.min(65534,Math.round((simulation || Date.now()-powerTime<2000) ? (latestWatts || 0) : 0)));
    if(records.length && t<=records.at(-1).t)return;
    engine.push(t, watts);
    const r = engine.result();
    lastResult = r;
    records.push({
        t,
        watts,
        hr: simulation ? latestHR : Date.now()-hrTime < 5000 ? latestHR : null
    });
    saveRide();
    if (records.length === 1)
        lastSecond = t;
    $("watts").textContent = watts + " W";
    showNum("mpa", r.mpa, " W");
    showNum("tp", r.tp, " W");
    showNum("pp", r.pp, " W");
    showNum("hie", r.hie, " kJ");
    showNum("ltp", r.ltp, " W");
    const f = Math.max(0, Math.min(1, Number(r.f) || 0));
    $("dial").style.setProperty("--fill", (f * 100) + "%");
    $("dialValue").textContent = r.state==="TP_TEST" ? Math.round(f * 100) + "%" : "—";
    if (r.state !== phase) {
        setPhase(r.state);
        say((simulation?"Demonstration":"Xert")+" phase changed to " + r.state.replace("_", " ") + ".");
    }
    const thresholdActive=r.state==="TP_TEST" && (simulation?demoStep===4:thresholdStarted!==null);
    if(thresholdActive){
        if(thresholdStarted===null)thresholdStarted=thresholdClock();
        $("thresholdElapsed").textContent=clock(thresholdClock()-thresholdStarted);
        if(f>=1){dialReached=true;recoveryReminder=false;}
        else if(dialReached && f<=.75)recoveryReminder=true;
    }
    $("dialCenter").classList.toggle("percentOnly",!dialReached);
    $("dialPercent").textContent = r.state==="TP_TEST" ? Math.round(f*100)+"%" : "—";
    showNum("dialTP", r.state==="TP_TEST" ? r.tp : null);
    const increaseEvent=r.state === "TP_TEST" && (r.raises > raised);
    if (r.state !== "TP_TEST") purpleUntil=0;
    if (increaseEvent) purpleUntil=Date.now()+3000;
    const increasing=r.state === "TP_TEST" && Date.now()<purpleUntil;
    $("dial").style.setProperty("--dialColor",increasing?"#9333ea":f<.5?"#68c88c":f<.75?"#e4c64f":"#f16d6d");
    $("effortNote").textContent=increasing?"Max effort: you are raising your TP":thresholdActive&&recoveryReminder?"Go again if you can. Ring the bell some more!":"";
    $("effortNote").hidden=r.state!=="TP_TEST";
    $("tpMetric").classList.toggle("raising",increasing);
    $("dialTP").classList.toggle("raising",increasing);
    if (increaseEvent) {
        raised = r.raises;
    }
    if (r.state === "LTP_TEST" && r.timeLeft != null) {
        $("timer").textContent = clock(r.timeLeft);
        $("timerLabel").textContent = r.steady ? "Hold steady" : "Time remaining";
    } else if (r.state === "TP_TEST" && r.stalled) {
        $("next").disabled = false;
        say("Xert reports the effort has stalled. Recover or choose Finish threshold assessment.");
    } else if (r.state === "PEAK_TEST")
        say(`Sprint phase: ${r.sprintsDone || 0} of 5 completed. Best peak power: ${Math.round(r.pp || 0)} W.`);
    if (r.state === "COOLDOWN") {
        $("next").disabled = false;
        $("next").textContent = "Finish cool-down & review";
    } else if (r.state === "WARMUP") {
        $("next").disabled = false;
        $("next").textContent = "Begin lower-threshold test";
    } else if (r.state === "LTP_TEST") {
        $("next").disabled = true;
        $("next").textContent = "LTP test runs automatically";
    } else if (r.state === "PEAK_TEST") {
        $("next").disabled = !(r.ppSuccess || r.sprintsDone >= 3 || !r.sprintsDone);
        $("next").textContent = r.ppSuccess ? "Continue to threshold test" : "Advance / skip remaining sprints";
    } else if (r.state === "TP_TEST") {
        $("next").disabled = !!thresholdReady;
        $("next").textContent = "Finish threshold assessment";
    }
    updateGuidance(r, watts);
    const pre=r.state==="TP_TEST" && (simulation?demoStep===3:!!thresholdReady);
    const showPre=pre && r.tp!=null;
    const newlyPre=showPre && $("prelimHint").classList.contains("hidden");
    $("prelimHint").classList.toggle("hidden",!showPre);
    if(newlyPre)requestAnimationFrame(()=>{if(!$("prelimHint").classList.contains("hidden"))$("metrics").scrollIntoView({block:"nearest",behavior:"auto"});});
    if(["WARMUP","LTP_TEST","PEAK_TEST"].includes(r.state))for(const id of ["tp","hie","ltp"])$(id).textContent="—";
    if(!simulation && r.state==="TP_TEST" && !pre && watts>(r.tp||Infinity))closeStrategies();
    try{audioTick(r,watts,increaseEvent);}catch(e){console.warn("Audio cue unavailable",e);}

    $("phaseProgress").style.width = phase === "LTP_TEST" && r.timeLeft != null ? ((1 - r.timeLeft / 600) * 100) + "%" : phase === "PEAK_TEST" ? Math.min(100, (r.sprintsDone || 0) * 20) + "%" : phase === "TP_TEST" ? Math.min(95, Math.round((r.f || 0) * 95)) + "%" : "0%";
}
function clock(s) {
    s = Math.max(0, Math.ceil(s));
    return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0")
}
function markNext() {
    const t = records.length ? records[records.length - 1].t : Math.floor(Date.now() / 1000);
    if(!records.length){say("Wait for the first recorded sample.");return;}
    engine.next();
    marks.push(t);
    saveRide();
    const r = engine.result();
    setPhase(r.state);
    say("Advanced to " + r.state + ".");
}
function startRide() {
    if (!engine || (!characteristic && !simulation))
        throw new Error("Connect Xert and a power meter first.");
    if (running || records.length)
        return;
    running = true;
    $("start").disabled = true;
    $("stop").disabled = false;
    setPhase(engine.result().state);
    $("next").disabled = false;
    $("next").textContent = "Begin lower-threshold test";
    tickTimer = setInterval(simulation ? simTick : recordSecond, simulation ? 100 : 1000);
    say("Recording started. Ride easily during warm-up; continue when ready.");
}
function finishReady(r) {
    say("");
    $("effortNote").textContent="";$("effortNote").hidden=true;
    $("validation").textContent="";
    saveRide();
    if(!simulation) downloadRide(false);
    $("applyYes").disabled = $("applyNo").disabled = practice || simulation || (records.length && acceptedRide(records[0].t));
    $("finishCard").classList.remove("hidden");
    $("next").disabled = true;
    $("stop").disabled = true;
    $("rPP").textContent = Math.round(r.pp || 0) + " W";
    $("rTP").textContent = r.tp == null ? "Not established" : Math.round(r.tp) + " W";
    $("rHIE").textContent = r.hie == null ? "Not established" : Number(r.hie).toFixed(1) + " kJ";
    $("rLTP").textContent = r.ltp == null ? "Not established" : Math.round(r.ltp) + " W";
    $("resultNote").textContent = simulation ? "Demonstration complete. Illustrative results only; no upload." : r.tpSuccess === false ? "Xert reports the threshold test did not reach its signature limit. The result may be too low; review before applying." : r.ppSkipped ? "Sprints were skipped. Xert marks this signature as an estimate." : "Fitness signature assessment complete. Review your results before uploading to Xert.";
}
async function upload(apply) {
    if (simulation) { say("Demonstration uploads are disabled."); return; }
    if (practice) { say("Practice mode: upload blocked."); return; }
    if (signatureUploading || testUploading || resetting) return;
    if(records.length && acceptedRide(records[0].t)) return;
    signatureUploading = true;
    let accepted=false;
    try {
        if (!records.length)
            throw new Error("No ride samples to upload.");
        applySignature = apply;
        fitBlob = makeFit(records);
        const r = lastResult || engine.result()
          , form = new FormData();
        form.append("file", fitBlob, "wmsig.fit");
        form.append("external_id", "ridge-wmsig-"+records[0].t);
        form.append("wmsig", "true");
        form.append("wmsig_apply", String(apply));
        marks.forEach(m => form.append("wmsig_marks[]", String(m)));
        if (r.pp != null)
            form.append("wmsig_signature[pp]", String(r.pp));
        if (r.tp != null)
            form.append("wmsig_signature[ftp]", String(r.tp));
        if (r.hie != null)
            form.append("wmsig_signature[hie]", String(r.hie));
        if (r.ltp != null)
            form.append("wmsig_signature[ltp]", String(r.ltp));
        const d = await api("/oauth/v2/upload", {
            method: "POST",
            body: form
        });
        accepted=true; markAccepted(records[0].t);
        $("uploadStatus").textContent = "Upload accepted; waiting for server replay…";
        await verifyUpload(d,r,apply);
        $("applyYes").disabled = $("applyNo").disabled = true;
    } catch (e) {
        $("uploadStatus").textContent = accepted ? "Upload accepted. Verification error: " + e.message + ". Check Xert; do not upload again." : "Upload error: " + e.message + ". Check Xert before retrying.";
    } finally { signatureUploading = false; }
}
async function verifyUpload(d,r,apply){
 const path=d.activity?.path;if(!path)throw new Error("No activity path returned; check Xert before retrying.");
 let status=d.activity?.status;
 for(let i=0;i<60 && !["completed","duplicate","failed"].includes(status);i++){
  await new Promise(resolve=>setTimeout(resolve,2000));
  const q=await api("/oauth/v2/upload/"+encodeURIComponent(path));status=q.status||q.activity?.status;
  if(status==="failed")throw new Error(q.reason||q.activity?.reason||"Server processing failed");
 }
 if(status==="failed")throw new Error("Server processing failed");
 if(!["completed","duplicate"].includes(status)){ $("uploadStatus").textContent="Still processing: "+path+". Check Xert before retrying.";return; }
 $("uploadStatus").textContent="Server status: "+status+" — "+path;
 const activity=await api("/oauth/v2/activity/"+encodeURIComponent(path));
 let info=null;if(apply)info=await api("/oauth/v2/training_info");
 $("validation").textContent="Client signature: "+JSON.stringify({pp:r.pp,ftp:r.tp,hie:r.hie,ltp:r.ltp})+"\nServer activity signature (may be ordinary analysis if not applied): "+JSON.stringify(activity.sig||activity.activity?.sig||null)+"\n"+(apply?"Current Xert signature: "+JSON.stringify(info?.signature||null):"Not applied: compare the WMS replay result in Xert; ordinary activity signature is not proof of equivalence.");
 downloadFile(new Blob([JSON.stringify({client:r,marks,upload:d,activity,currentSignature:info?.signature},null,2)],{type:"application/json"}),"Xert-validation-"+records[0].t+".json");
}
function makeFit(rows) {
    // Minimal FIT file: file_id definition/data and 1-second record messages (timestamp, HR, power).
    const chunks = [];
    const u8 = (v) => [v & 255]
      , u16 = v => [v & 255, (v >> 8) & 255]
      , u32 = v => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >> 24) & 255];
    const crcTable = Array.from({
        length: 256
    }, (_, i) => {
        let c = i;
        for (let j = 0; j < 8; j++)
            c = (c & 1) ? ((c >> 1) ^ 0xA001) : (c >> 1);
        return c
    }
    );
    const crc = a => {
        let c = 0;
        for (const b of a)
            c = (c >> 8) ^ crcTable[(c ^ b) & 255];
        return c
    }
    ;
    const put = a => chunks.push(...a);
    // File ID definition, local message 0, global message 0. Field sizes total 13 bytes.
    put([0x40, 0, 0, 0, 0, 5, 0, 1, 0, 1, 2, 132, 2, 2, 132, 3, 4, 140, 4, 4, 134]);
    const nowFit = rows[0].t - 631065600;
    // File type=activity(4), manufacturer=development(255), product=1, serial=1, created time.
    put([0, 4, 255, 0, 1, 0, 1, 0, 0, 0, ...u32(nowFit)]);
    // Creator device_info: development manufacturer, product name and version.
    put([0x45,0,0,23,0,6,253,4,134,0,1,2,2,2,132,4,2,132,5,2,132,27,24,7]);
    const productName = Array.from(new TextEncoder().encode("Sig Test by Ridge Rider"));
    put([5,...u32(nowFit),0,...u16(255),...u16(1),...u16(530),...productName,...Array(24-productName.length).fill(0)]);
    // Record definition, local message 1, global 20
    put([0x41, 0, 0, 20, 0, 3, 253, 4, 134, 3, 1, 2, 7, 2, 132]);
    for (const x of rows) {
        const stamp = x.t - 631065600;
        put([1, ...u32(stamp), ...(x.hr == null ? [255] : u8(x.hr)), ...u16(Math.min(65534, x.watts))]);
    }
    const start = rows[0].t - 631065600, end = rows[rows.length-1].t - 631065600;
    const duration = (end-start+1)*1000;
    const avg = Math.round(rows.reduce((a,x)=>a+x.watts,0)/rows.length);
    const max = rows.reduce((a,x)=>Math.max(a,x.watts),0);
    // Lap, session and activity summaries.
    put([0x42,0,0,19,0,7,253,4,134,2,4,134,7,4,134,8,4,134,19,2,132,20,2,132,25,1,0]);
    put([2,...u32(end),...u32(start),...u32(duration),...u32(duration),...u16(avg),...u16(max),2]);
    put([0x43,0,0,18,0,8,253,4,134,2,4,134,7,4,134,8,4,134,5,1,0,20,2,132,21,2,132,26,2,132]);
    put([3,...u32(end),...u32(start),...u32(duration),...u32(duration),2,...u16(avg),...u16(max),...u16(1)]);
    put([0x44,0,0,34,0,4,253,4,134,0,4,134,1,2,132,2,1,0]);
    put([4,...u32(end),...u32(duration),...u16(1),0]);
    const data = chunks
      , header = [14, 0x20, 0, 0, ...u32(data.length), 46, 70, 73, 84];
    const hcrc = crc(header);
    const all = [...header, ...u16(hcrc), ...data];
    put([]);
    const dcrc = crc(all);
    all.push(...u16(dcrc));
    return new Blob([new Uint8Array(all)],{
        type: "application/vnd.ant.fit"
    });
}
$("xertConnect").addEventListener("click", () => login().catch(e => connectionError(e.message)));
$("bleConnect").addEventListener("click", () => connectBLE().catch(e => say(e.message)));
$("start").addEventListener("click", () => {
    try {
        startRide()
    } catch (e) {
        say(e.message)
    }
}
);
$("next").addEventListener("click", () => {
    if (simulation) {if(running && simPaused && demoStep===2 && records.length===1165) advanceDemo(); return;}
    if (!engine || !running)
        return;
    const r = engine.result();
    if (r.state === "COOLDOWN") {
        running = false;
        clearInterval(tickTimer);
        lastResult=r;
        finishReady(r);
        $("next").disabled = true;
        return;
    }
    if (r.state === "LTP_TEST")
        return;
    if (r.state === "PEAK_TEST" && !r.ppSuccess && !confirm("The engine has not confirmed five sprints. Skip the remaining sprints? The signature will be an estimate."))
        return;
    if (r.state === "TP_TEST" && !r.stalled && !confirm("Xert has not marked the effort as stalled. Finish the threshold test anyway?"))
        return;
    markNext();
}
);
$("stop").addEventListener("click", () => {
    if (confirm("Stop recording now? An early stop is an incomplete test and cannot be submitted as a completed signature test.")) {
        running = false;
        clearInterval(tickTimer);
        $("start").disabled = true;
        $("next").disabled = true;
        $("stop").disabled = true;
        $("finishCard").classList.add("hidden");
        say(simulation?"Demonstration stopped. Reset to start again.":"Recording stopped. Download backups or use Test Upload for an ordinary activity."); if(simulation) $("simPause").disabled=true;
        if (engine) {
            engine.delete();
            engine = null;
        }
    }
}
);
function openApplyDialog(){const d=$("applyDialog");d.showModal();$("applyTitle").focus({preventScroll:true});d.scrollTop=0;requestAnimationFrame(()=>{if(d.open)d.scrollTop=0;});}
$("applyYes").addEventListener("click", openApplyDialog);
function chooseUpload(apply){
 $("applyDialog").close();
 if(simulation){$("uploadStatus").textContent="Preview only: "+(apply?"Upload and apply signature":"Upload as normal activity")+" selected. No upload or signature change performed.";return;}
 upload(apply);
}
$("applyNormal").onclick=()=>chooseUpload(false);
$("applyConfirm").onclick=()=>chooseUpload(true);
$("previewUpload").onclick=()=>{if(!simulation||$("finishCard").classList.contains("hidden"))return;$("uploadStatus").textContent="";openApplyDialog();};
$("applyNo").addEventListener("click", () => upload(false));
$("disconnect").addEventListener("click", () => {
    sessionStorage.removeItem("xert_hosted_tokens");
    token = refreshToken = null;
    expiresAt = 0;
    connectionError();
    conn("Disconnected");
    $("connectStatus").textContent = "Local token removed. You can also revoke this app under Xert → Integrations → Connected Apps.";
}
);
(async () => {
    try {
        await callback();
    } catch (e) {
        connectionError(e.message)
    }
    try {
        const saved = JSON.parse(sessionStorage.getItem("xert_hosted_tokens") || "null");
        if (saved && !token) {
            token = saved.token;
            refreshToken = saved.refreshToken;
            expiresAt = saved.expiresAt;
            await connected();
        }
    } catch (e) {
        connectionError("Xert reconnect needed: " + e.message)
    }
}
)();

let practice=false, sprintStart=0, recoveryUntil=0, previousSprints=0, previousPhase="", thresholdReady=0;
const backupKey="xert_companion_ride_v2";
function saveRide(){
 if(!records.length || simulation)return;
 try {localStorage.setItem(backupKey,JSON.stringify({records,marks,lastResult,practice}));}
 catch(e){$("backupStatus").textContent="BACKUP FAILED: download manually now";}
}
function downloadFile(blob,name){
 const a=document.createElement("a"); a.href=URL.createObjectURL(blob); a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function downloadRide(fit){
 if(simulation){say("Demonstration data cannot be exported as an activity.");return;}
 let b=records.length?{records,marks,lastResult,practice}:JSON.parse(localStorage.getItem(backupKey)||"null");
 if(!b?.records?.length){say("No saved ride");return;}
 downloadFile(fit?makeFit(b.records):new Blob([JSON.stringify(b)],{type:"application/json"}),`Xert-${b.records[0].t}.${fit?"fit":"json"}`);
}
function updateGuidance(r,w){
 const now=simulation ? simEpoch+records.length : Date.now()/1000;
 $("elapsed").textContent=clock(records.length);
 if (!$("backupStatus").textContent.startsWith("BACKUP FAILED")) $("backupStatus").textContent=simulation?"Demonstration — no activity saved":"Recording is working";
 drawPower();
 if(!simulation && Date.now()-hrTime>=5000)$("hr").textContent="—";
 if(previousPhase!==r.state){sprintStart=0; recoveryUntil=0; if(r.state==="TP_TEST")thresholdReady=now; previousPhase=r.state;}
 $("thresholdBegin").disabled=!(running && r.state==="TP_TEST" && thresholdReady);
 if(r.state==="PEAK_TEST"){
 const n=r.sprintsDone||0;
 $("prelimHint").classList.add("hidden");
 if(n>previousSprints){recoveryUntil=now+120;sprintStart=0;previousSprints=n;}
 if(r.ppSuccess || n>=5){$("timerLabel").textContent="Recover"; $("timer").textContent=clock(Math.max(0,now-(recoveryUntil-120))); $("instructions").textContent="Recover fully before beginning the threshold test. Hydrate! Continue when you feel ready.";}
 else if(now<recoveryUntil){$("timerLabel").textContent="Recover";$("instructions").textContent="Recover easily. Next sprint in "+clock(recoveryUntil-now);$("timer").textContent=clock(recoveryUntil-now);}
 else if(w>Math.max(250,(r.tp||150)*1.7) && !sprintStart){sprintStart=now;}
 if(!(r.ppSuccess || n>=5) && sprintStart && now>=recoveryUntil){$("timerLabel").textContent="Sprint!";let sec=Math.min(5,Math.floor(now-sprintStart)+1);$("instructions").textContent="SPRINT! Stand up and smash those pedals. 😬 "+sec+"/5 seconds (power-based cue; Xert confirms count).";$("timer").textContent=clock(5-sec);if(sec===5){sprintStart=0;recoveryUntil=now+120;}}
 else if(!(r.ppSuccess || n>=5) && now>=recoveryUntil){$("timerLabel").textContent="Ready";$("instructions").textContent="Ready: select a gear or resistance level that avoids spinning out, then sprint for five seconds.";$("timer").textContent="Ready";}
 $("skipHint").classList.toggle("hidden", simulation || !(n>=3 && n<5 && !r.ppSuccess));
 }else if(r.state==="TP_TEST"){
 $("timerLabel").textContent=thresholdReady?"Recover":"Threshold effort";
 $("timer").textContent=thresholdReady?clock(now-thresholdReady):"Active";
 if(thresholdReady){$("thresholdHelp").classList.remove("hidden");$("instructions").textContent="Recover fully before beginning the threshold test. Hydrate! Continue when you feel ready.";}
 }else if(r.state!=="LTP_TEST"){$("timer").textContent="—";$("timerLabel").textContent="Phase timer";}
 $("timerLabel").classList.toggle("cue",["Hold steady","Sprint!"].includes($("timerLabel").textContent));
}
$("downloadFit").onclick=()=>downloadRide(true);
$("downloadJson").onclick=()=>downloadRide(false);

$("thresholdBegin").onclick=()=>{if(simulation || !running || phase!=="TP_TEST" || !thresholdReady)return; closeStrategies(); thresholdReady=0; resetThresholdUI();thresholdStarted=thresholdClock(); $("thresholdBegin").disabled=true;$("thresholdHelp").classList.remove("hidden");$("instructions").textContent=thresholdInstructions;};


// Explicit ordinary activity upload, independent of signature completion.
let testUploading=false;
$("testUpload").onclick=async()=>{
 const status=$("testStatus");
 if(simulation){status.textContent="Demonstration uploads are disabled.";return;}
 if(testUploading || signatureUploading || resetting)return;
 if(running){status.textContent="Stop recording before test upload.";return;}
 try{
 const b=records.length?{records,marks,lastResult,practice}:JSON.parse(localStorage.getItem(backupKey)||"null");
 if(!b?.records?.length)throw new Error("No recorded ride available.");
 if(acceptedRide(b.records[0].t)){status.textContent="This recording has already been accepted by Xert.";return;}
 if(!confirm("Upload "+b.records.length+" samples as an ordinary Xert activity? No signature update is explicitly requested, but normal Xert analysis may affect fitness history. Check Xert before retrying to avoid duplicates."))return;
 testUploading=true;$("testUpload").disabled=true;
 const blob=makeFit(b.records), name=`Xert-test-${b.records[0].t}`;
 localStorage.setItem(backupKey,JSON.stringify(b));
 downloadFile(new Blob([JSON.stringify(b)],{type:"application/json"}),name+".json");
 downloadFile(blob,name+".fit");
 status.textContent="Backup retained in browser. Uploading ordinary activity…";
 const form=new FormData();form.append("file",blob,name+".fit");form.append("external_id","ridge-ordinary-"+b.records[0].t);
 await ensureToken();
 const response=await fetch(API+"/oauth/v2/upload",{method:"POST",headers:{Authorization:`Bearer ${token}`},body:form});
 if(response.ok)markAccepted(b.records[0].t);
 const body=await response.text();
 status.textContent=response.ok?"Upload accepted. Check Xert for processing results before retrying.":`Upload failed (HTTP ${response.status}). Backup retained.`;status.title=body;
 }catch(e){status.textContent="Test upload error: "+e.message+". Check Xert before retrying.";}
 finally{testUploading=false;$("testUpload").disabled=false;}
};

// Reset only ride state; preserve authorization and Bluetooth subscription.
$("newRide").onclick=()=>{
 if(simulation){if(running){say("Exit demo first.");return;} resetSim();return;}
 if(resetting || testUploading || signatureUploading){say("Wait for the current operation to finish.");return;}
 if(running){say("Stop recording before starting a new ride.");return;}
 if(!EngineClass || !token){say("Connect Xert first.");return;}
 resetting=true;
 let fresh=null;
 try{
  const b=records.length?{records,marks,lastResult,practice}:JSON.parse(localStorage.getItem(backupKey)||"null");
  if(b?.records?.length){
   if(!confirm("Start a new ride? The previous ride will be archived in this browser and FIT and JSON downloads will be attempted. Check your Downloads folder."))return;
   const name=`Xert-${b.records[0].t}`;
   const blob=makeFit(b.records);
   localStorage.setItem(backupKey+"_archive_"+b.records[0].t,JSON.stringify(b));
   downloadFile(new Blob([JSON.stringify(b)],{type:"application/json"}),name+".json");
   downloadFile(blob,name+".fit");
  }
  fresh=new EngineClass();
  localStorage.removeItem(backupKey);
  if(engine)engine.delete();
  engine=fresh;fresh=null;
  clearInterval(tickTimer);tickTimer=null;running=false;
  records=[];marks=[];lastResult=null;raised=0;purpleUntil=0;applySignature=false;fitBlob=null;$("testUpload").disabled=false;$("validation").textContent="";
  lastSecond=0;lastWatts=0;sprintStart=0;recoveryUntil=0;previousSprints=0;previousPhase="";thresholdReady=0;
  practice=false;
  setPhase("WARMUP");
  for(const id of ["watts","mpa","pp","tp","hie","ltp","dialValue","timer"])$(id).textContent="—";
  for(const id of ["rPP","rTP","rHIE","rLTP","resultNote","uploadStatus","testStatus"])$(id).textContent="";
  $("timerLabel").textContent="Phase timer";$("timerLabel").classList.remove("cue");$("thresholdBegin").disabled=true;drawPower();$("elapsed").textContent="00:00";
  $("phaseProgress").style.width="0%";$("dial").style.setProperty("--fill","0%");
  $("finishCard").classList.add("hidden");$("next").textContent="Continue";
  $("next").disabled=true;$("stop").disabled=true;$("start").disabled=!characteristic;
  $("backupStatus").textContent="No samples yet";
  say(characteristic?"New ride ready. Press Start ride.":"New ride ready. Reconnect power meter.");
 }catch(e){if(fresh)fresh.delete();say("Reset failed: "+e.message+". Download backups before retrying.");}
 finally{resetting=false;}
};

const thresholdInstructions="Ride hard enough to fill the effort dial. Keep TP value increasing until you can't. When dial turns purple and TP increases (clang = W bump), push as long as you can. Partially recover and repeat if you have more to give. Stop for unusual symptoms such as chest pain or dizziness.";
let hrTime=0, hrDevice=null;
$("hrConnect").onclick=async()=>{
 try {
 if(hrDevice?.gatt.connected){hrDevice.gatt.disconnect();return;}
 const d=await navigator.bluetooth.requestDevice({filters:[{services:["heart_rate"]}]});
 hrDevice=d;
 d.addEventListener("gattserverdisconnected",()=>{if(hrDevice!==d)return;latestHR=null;hrTime=0;$("hr").textContent="—";$("hrConnect").textContent="Connect heart rate (optional)";});
 const server=await d.gatt.connect(); const service=await server.getPrimaryService("heart_rate"); const c=await service.getCharacteristic("heart_rate_measurement");
 c.addEventListener("characteristicvaluechanged",e=>{const v=e.target.value;const wide=v.getUint8(0)&1;latestHR=wide?v.getUint16(1,true):v.getUint8(1);hrTime=Date.now();$("hr").textContent=latestHR+" bpm";});
 await c.startNotifications(); $("hrConnect").textContent="Disconnect heart rate";
 }catch(e){say("Heart rate: "+e.message);if(hrDevice?.gatt.connected)hrDevice.gatt.disconnect();}
};
function drawPower(){
 const c=$("powerChart"), w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;
 const d=devicePixelRatio||1;c.width=w*d;c.height=h*d;const ctx=c.getContext("2d");ctx.scale(d,d);
 ctx.fillStyle="#080d12";ctx.fillRect(0,0,w,h);ctx.font="11px system-ui";ctx.fillStyle="#a4b3c1";
 let peak=100;for(const r of records)peak=Math.max(peak,r.watts);peak=Math.ceil(peak/50)*50;
 ctx.fillText(peak+" W",4,12);ctx.fillText("0",4,h-13);if(w>400)ctx.fillText("Power",58,12);
 const origin=records.length?records[0].t:0;
 const elapsed=records.length?Math.max(0,records[records.length-1].t-origin):0;
 const span=Math.max(2700,Math.ceil(elapsed/300)*300), x0=46, width=Math.max(1,w-x0-24);
 for(let t=0;t<=span;t+=300){const x=x0+t/span*width;ctx.strokeStyle="#34414c";ctx.lineWidth=.5;ctx.beginPath();ctx.moveTo(x,15);ctx.lineTo(x,h-15);ctx.stroke();ctx.fillStyle="#a4b3c1";ctx.textAlign="center";if(t%(w<450?900:w<700?600:300)===0)ctx.fillText(clock(t),x,h-3);}ctx.textAlign="start";
 if(!records.length)return;ctx.strokeStyle="#65b7e8";ctx.lineWidth=1.4;ctx.beginPath();

 for(let i=0;i<records.length;i++){const r=records[i],x=x0+(r.t-origin)/span*width,y=h-15-r.watts/peak*(h-30);if(r.t<origin)continue;ctx.lineTo(x,y);}ctx.stroke();
}
window.addEventListener("resize",drawPower);drawPower();

// Fixed offline demonstration, isolated from activity storage and uploads.
let simulation=false, simEpoch=0, simPaused=false, simEnergy=22000;
let simProfile;
function randomProfile(){const u=Math.random(),range=u<.30?[155,205]:u<.75?[205,295]:u<.95?[295,365]:[365,435];const tp=Math.round(range[0]+Math.random()*(range[1]-range[0])),hie=Math.round((tp*.075+Math.random()*6)*10)/10;return {tp,pp:Math.round(tp*(3.3+Math.random()*1.1)),hie,ltp:Math.round(tp-hie*1000/400)};}

// Seconds: 5 min warmup, 10 min LTP, 10 min sprints, 11 min TP, 2 min cooldown.
function simPowerAt(n){const p=simProfile;
 if(n<300)return p.tp*(.44+.24*n/300);
 if(n<900)return p.tp*.54+(p.ltp-p.tp*.54)*Math.min(1,(n-300)/420);
 if(n>=1165&&n<1500)return p.tp*.5;
 if(n<1500){let k=(n-900)%125, attempt=Math.floor((n-900)/125);return k>=10&&k<15?p.pp*[.92,.96,.98,1,.99][attempt]-p.pp*.025*(k-10):p.tp*.5;}
 if(n<1680)return p.tp*.48;
 if(n<1860)return p.tp*1.28;
 if(n<1980)return p.tp*.48;
 if(n<2160)return p.tp*1.46;
 return n===2160?0:p.tp*.42;
}
class DemoEngine {
 constructor(){this.state='WARMUP';this.n=0;this.peak=0;this.finishAt=null;this.finalTP=null;this.offset=0;this.skippedCount=null;}
 push(t,w){this.n++;const n=this.n+this.offset;this.peak=Math.max(this.peak,w);this.state=demoPhases[demoStep];}
 result(){let n=this.n+this.offset,p=simProfile,done=this.finishAt!==null,count=this.skippedCount??[915,1040,1165,1290,1415].filter(x=>n>=x).length;
 let base=Math.round(p.tp*.88), mid=Math.round(p.tp*.94), tp=n<911?null:n<1780?base:n<1860?Math.round(base+(mid-base)*(n-1780)/80):n<2100?mid:n<2160?Math.round(mid+(p.tp-mid)*(n-2100)/60):p.tp;
 if(done)tp=this.finalTP;
 let f=done?0:n<1680?0:n<1780?(n-1680)/100:n<=1860?1:n<1980?1-.4*(n-1860)/120:n<2100?.6+.4*(n-1980)/120:n<=2160?1:0;
 let w=simPowerAt(Math.max(0,n-1)), mpa=n<911?null:n<1680?this.peak:n<=2160&&f>0?Math.max(w,Math.round(this.peak-(this.peak-w)*f)):this.peak;
 return {state:this.state,timeLeft:Math.max(0,900-n),steady:n>=720,pp:this.peak||null,sprintsDone:count,ppSuccess:count===5,tp,hie:n>=911?p.hie:null,ltp:tp==null?null:Math.round(tp-p.hie*1000/400),mpa,f,stalled:done,tpSuccess:done,raises:tp==null?0:Math.max(0,tp-base)};}
 delete(){}
}
function resetSim(){clearInterval(tickTimer);running=false;if(engine)engine.delete();engine=null;records=[];marks=[];lastResult=null;raised=0;purpleUntil=0;fitBlob=null;previousPhase='';previousSprints=0;sprintStart=0;recoveryUntil=0;thresholdReady=0;simPaused=false;$('resumeHint').classList.add('hidden');simEnergy=22000;simEpoch=Math.floor(Date.now()/1000);$('simPause').textContent='Continue';$('simPause').disabled=true;$('finishCard').classList.add('hidden');$('elapsed').textContent='00:00';$('timer').textContent='—';$('timerLabel').textContent='Phase timer';$('phaseProgress').style.width='0%';$('stop').disabled=true;$('thresholdBegin').disabled=true;for(const id of ['hr','livePower','watts','mpa','tp','pp','hie','ltp','dialValue'])$(id).textContent='—';setPhase('WARMUP');drawPower();$('start').disabled=false;$('simulation').disabled=false;$('connectStatus').textContent='Ready to begin demonstration. No connections required.';say('');}
$('simulation').onchange=()=>{if(running||records.length||testUploading||signatureUploading){$('simulation').checked=simulation;say('Reset the current ride before switching modes.');return;}simulation=$('simulation').checked;$('simControls').classList.toggle('hidden',!simulation);for(const id of ['downloadFit','downloadJson','testUpload','hrConnect','xertConnect','disconnect'])$(id).disabled=simulation; $('bleConnect').disabled=simulation||!EngineClass||!navigator.bluetooth;if(simulation){resetSim();}else{engine=EngineClass?new EngineClass():null;$('start').disabled=!engine||!characteristic;$('disconnect').disabled=!token;}};
$('simPause').onclick=()=>{if(!running)return;if(simPaused&&engine.finishAt===null&&records.length+engine.offset>=2160){$('next').click();return;}if(simPaused)closeStrategies();simPaused=!simPaused;$('simPause').textContent=simPaused?'Continue':'Continue';$('resumeHint').classList.toggle('hidden',!simPaused);};
const originalStart=startRide;
startRide=function(){if(simulation){if(running||records.length)return;simProfile=randomProfile();simEnergy=simProfile.hie*1000;engine=new DemoEngine();simEpoch=Math.floor(Date.now()/1000);$('simulation').disabled=true;$('simPause').disabled=false;}originalStart();};
let demoSnapshot=null, demoLastSprint=0, demoStep=0;
const demoEnds=[300,900,1165,1680,2160,2280];
const demoPhases=["WARMUP","LTP_TEST","PEAK_TEST","TP_TEST","TP_TEST","COOLDOWN"];
let cooldownHold=0;
const demoText=["Warm-up: ride easily until ready to begin the lower threshold assessment.","Lower threshold: ride at a steady intensity at which you can still talk comfortably without gasping. The actual assessment takes ten minutes. Talk to your handlebar or recite song lyrics if that helps. 🙂","Sprint assessment: complete up to five maximal five-second sprints, recovering between them.","Recover fully before beginning the threshold test. Hydrate! A preliminary fitness signature has been established.",thresholdInstructions,"Cool-down: ride easily before reviewing your fitness signature."];
function demoCapture(){demoSnapshot={records:records.slice(),engine:{...engine},step:demoStep,raised,previousPhase,previousSprints};}
function demoPause(){simPaused=true;$("simPause").disabled=false;$("simPause").textContent="Continue";$("demoReplay").hidden=false;$("resumeHint").classList.add("hidden");$("instructions").textContent=demoText[demoStep];if(demoStep===2){$("skipHint").classList.add("hidden");$("next").disabled=false;$("next").textContent="Skip remaining sprints";$("simPause").disabled=true;$("resumeHint").classList.add("hidden");}}
function demoSample(){let n=records.length,w=simPowerAt(n);if(n>=2160)w=simProfile.tp*.42;w=Math.max(0,Math.round(w+(Math.random()-.5)*simProfile.tp*.065+Math.sin(n*1.7)*simProfile.tp*.0175));latestWatts=w;latestHR=Math.round(75+85*Math.min(1,w/simProfile.tp));$("livePower").textContent=w+" W";$("hr").textContent=latestHR+" bpm";recordSecond();}
function simTick(){if(simPaused||!running)return;try{let n=records.length, k=(n-900)%125, sprint=n>=900&&n<1165&&k>=10&&k<15; if(sprint && Date.now()-demoLastSprint<1000)return;let batch=sprint?1:demoStep===4?5:demoStep===2?12:10; if(sprint){demoLastSprint=Date.now();if(k===10){audioSprint=records.length;sprintCue();}}for(let i=0;i<batch&&records.length<demoEnds[demoStep];i++){n=records.length;k=(n-900)%125;if(!sprint&&n>=900&&n<1165&&k>=10&&k<15)break;if(sprint&&i>0)break;demoSample();}n=records.length;$("next").disabled=true;$("thresholdBegin").disabled=true;$("simPause").disabled=true;$("instructions").textContent=demoText[demoStep];if(demoStep===2){let k=(n-900)%125;$("instructions").textContent=k>10&&k<=15?"SPRINT! Stand up and smash those pedals. 😬":k<=10?"Get ready: select a gear or resistance level that avoids spinning out.":"Recover easily before the next sprint.";$("skipHint").classList.add("hidden");if(n>=1165&&n<1415){$("next").disabled=false;$("next").textContent="Skip remaining sprints";}}if(demoStep===3){$("thresholdHelp").classList.remove("hidden");$("timerLabel").textContent="Recover";$("timer").textContent=clock(Math.max(0,n-1500));}if(demoStep===4){$("thresholdHelp").classList.remove("hidden");if(n>=1860&&n<1980)$("instructions").textContent="Recover below threshold. Attempt another effort if you think you can increase TP further.";}if(n>=demoEnds[demoStep]){if(demoStep===2 && sprintCueTimer!==null)return;if(demoStep===5){if(!cooldownHold)cooldownHold=Date.now()+4000;if(Date.now()<cooldownHold)return;running=false;clearInterval(tickTimer);finishReady(engine.result());return;}demoPause();}}catch(e){running=false;clearInterval(tickTimer);say("Demonstration stopped: "+e.message);}}
// View switching does not recreate the engine or sensor connections.
function syncView(){
 const finished=!$("finishCard").classList.contains("hidden");
 const active=running; const started=records.length>0;
 $("setup").classList.toggle("hidden",active||finished||started);
 $("ride").classList.toggle("hidden",finished);
 $("metrics").classList.toggle("hidden",!active||finished);
 $("tools").classList.toggle("hidden",simulation||active||(!started&&!finished));
 $("restartView").classList.toggle("hidden",!finished);
 $("simControls").classList.toggle("hidden",!simulation||!active);
 $("start").hidden=active||started;
 $("newRide").hidden=active;
}
$("restartView").onclick=()=>{$("newRide").click();syncView();};
const baseRecord=recordSecond;recordSecond=function(){baseRecord();syncView();};
const baseFinish=finishReady;finishReady=function(r){baseFinish(r);syncView();window.scrollTo(0,0);};
for(const id of ["start","stop","newRide","simulation"])$(id).addEventListener("click",()=>{syncView();drawPower();});
syncView();

for(const button of document.querySelectorAll(".metricHelp")){button.addEventListener("click",()=>document.getElementById(button.dataset.help).showModal());}

let audioCtx=null, audioSprint=-Infinity, audioBell=0, wake=null, modeChosen=false;
function tone(freq,duration,metal=false){if(!audioCtx||!($("soundCues")?.checked ?? true))return;const t=audioCtx.currentTime;for(const ratio of (metal?[1,2.01,2.76,4.12]:[1])){const o=audioCtx.createOscillator(),g=audioCtx.createGain();o.frequency.value=freq*ratio;o.type="sine";g.gain.setValueAtTime(metal?.09/Math.pow(ratio,.8):.26,t);g.gain.exponentialRampToValueAtTime(.001,t+duration/Math.sqrt(ratio));o.connect(g).connect(audioCtx.destination);o.start(t);o.stop(t+duration);}}
// Synthesized bell partials measured approximately from the reference recording.
function bellStrike(){if(!audioCtx||!($('soundCues')?.checked ?? true))return;const t=audioCtx.currentTime;for(const [f,a,d] of [[778,.018,.65],[1546,.10,.55],[1727,.065,.45],[2842,.045,.28],[4119,.018,.14],[5482,.012,.09]]){const o=audioCtx.createOscillator(),g=audioCtx.createGain();o.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(a*2,t+.004);g.gain.exponentialRampToValueAtTime(.0001,t+d);o.connect(g).connect(audioCtx.destination);o.start(t);o.stop(t+d+.01);}}
let sprintCueTimer=null;
function clearSprintCue(){clearTimeout(sprintCueTimer);sprintCueTimer=null;$("sprintOverlay").hidden=true;}
function sprintCue(){clearSprintCue();let count=5;const step=()=>{if(!running||phase!=="PEAK_TEST"||count===0){clearSprintCue();return;}$("sprintOverlay").hidden=false;$("sprintOverlay").textContent=count;try{tone(count===1?1100:850,(count===1?.85:.12));}catch(e){}count--;sprintCueTimer=setTimeout(step,1000);};step();}
function audioTick(r,w,increase){const n=records.length;if(!simulation&&r.state==="PEAK_TEST"&&w>Math.max(250,(r.tp||150)*1.7)&&n-audioSprint>100){audioSprint=n;sprintCue();}if(increase&&Date.now()-audioBell>=950){audioBell=Date.now();bellStrike();}}

const fullscreenSupported=!!(document.fullscreenEnabled && document.documentElement.requestFullscreen);
$("fullToggle").hidden=!fullscreenSupported;

$("compatNotice").hidden=!!navigator.bluetooth;
function leaveFullscreen(){if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});}
async function full(){if(!fullscreenSupported)return;try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch(e){say("Fullscreen unavailable: "+e.message);}}
$("fullToggle").onclick=full;document.addEventListener("fullscreenchange",()=>{$("fullToggle").textContent=document.fullscreenElement?"⤢":"⛶";$("fullToggle").title=document.fullscreenElement?"Exit fullscreen":"Enter fullscreen";$("fullToggle").setAttribute("aria-label",$("fullToggle").title);drawPower();});
let wakePending=false;
function wantsWake(){return running||!$("finishCard").classList.contains("hidden");}
async function keepAwake(){if(wakePending||!wantsWake()||!navigator.wakeLock||document.visibilityState!=="visible"||(wake&&!wake.released))return;wakePending=true;try{const lock=await navigator.wakeLock.request("screen");if(!wantsWake()){await lock.release();return;}wake=lock;lock.addEventListener("release",()=>{if(wake===lock)wake=null;});}catch(e){}finally{wakePending=false;}}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")keepAwake();});
for(const id of ["simulation"])$(id).addEventListener("change",()=>{modeChosen=true;syncView();});
const start54=startRide;startRide=function(){if(!false&&!modeChosen&&simulation&&!confirm("Start guided demonstration?"))return;try{if(($("soundCues")?.checked ?? true)){audioCtx=audioCtx||new (window.AudioContext||window.webkitAudioContext)();audioCtx.resume().catch(()=>{});}}catch(e){} audioSprint=-Infinity;audioBell=0;start54();if(running){if(fullscreenSupported&&!document.fullscreenElement)full();keepAwake();}};
const sync54=syncView;syncView=function(){sync54();$("modeLabel").textContent=$("simulation").checked?"DEMONSTRATION":"";if(!running)clearSprintCue();if(!wantsWake()&&wake){wake.release().catch(()=>{});wake=null;}else if(wantsWake())keepAwake();if(!running)$("backupStatus").textContent=records.length?"Recording saved locally":"No samples yet";};
$("newRide").addEventListener("click",()=>{modeChosen=false;syncView();if(!running&&!records.length)leaveFullscreen();});syncView();

$("hostClient").value=CLIENT_ID;

$("redirectText").value=REDIRECT;
$("hostConfig").hidden=!!localStorage.getItem("xert_confirmed_client") && CLIENT_ID===localStorage.getItem("xert_confirmed_client");
$("configToggle").onclick=()=>{$("hostConfig").hidden=!$("hostConfig").hidden;};
$("copyRedirect").onclick=async()=>{try{await navigator.clipboard.writeText(REDIRECT);$("copyRedirect").textContent="Copied";}catch(e){$("redirectText").select();say("Copy the selected redirect address manually.");}};

function demoExit(){leaveFullscreen();closeStrategies();clearInterval(tickTimer);clearSprintCue();running=false;resetSim();$("simulation").checked=false;$("simulation").dispatchEvent(new Event("change"));$("finishCard").classList.add("hidden");$("connectStatus").textContent=token?(characteristic?"Ready to start ride.":"Pair your power meter."):"Connect to Xert to begin.";syncView();}
$("demoStart").onclick=()=>{if(running||records.length)return;$("simulation").checked=true;$("simulation").dispatchEvent(new Event("change"));demoStep=0;cooldownHold=0;demoLastSprint=0;startRide();demoCapture();$("instructions").textContent=demoText[0];syncView();};
function advanceDemo(){if(!running||!simPaused)return;say("");closeStrategies();if(demoStep===2)engine.skippedCount=3;demoStep++;if(demoStep===4)resetThresholdUI();if(demoStep===5){engine.finalTP=simProfile.tp;engine.finishAt=records.length;cooldownHold=0;}engine.state=demoPhases[demoStep];setPhase(engine.state);simPaused=false;demoCapture();$("resumeHint").classList.add("hidden");$("demoReplay").hidden=true;$("simPause").disabled=true;$("next").disabled=true;$("instructions").textContent=demoText[demoStep];}
$("simPause").onclick=()=>{if(demoStep!==2)advanceDemo();};
$("demoReplay").onclick=()=>{if(!simPaused||!demoSnapshot)return;say("");clearSprintCue();records=demoSnapshot.records.slice();Object.assign(engine,demoSnapshot.engine);demoStep=demoSnapshot.step;resetThresholdUI();closeStrategies();setPhase(demoPhases[demoStep]);raised=demoSnapshot.raised;previousPhase=demoSnapshot.previousPhase;previousSprints=demoSnapshot.previousSprints;audioSprint=-Infinity;demoLastSprint=0;purpleUntil=0;simPaused=false;$("resumeHint").classList.add("hidden");$("demoReplay").hidden=true;$("simPause").disabled=true;drawPower();};
$("demoExit").onclick=demoExit;
const oldSync=syncView;syncView=function(){oldSync();$("demoExit").hidden=!simulation;$("stop").hidden=simulation;$("restartView").textContent=simulation?"Return to setup":"New ride / Reset";for(const id of ["applyNo","applyYes"])$(id).hidden=simulation;$("previewUpload").hidden=!simulation||$("finishCard").classList.contains("hidden");};
$("restartView").onclick=()=>{if(simulation)demoExit();else{$("newRide").click();syncView();}};

function openStrategies(){const d=$("strategiesDialog");if(!d.open)d.showModal();d.focus({preventScroll:true});d.scrollTop=0;requestAnimationFrame(()=>{if(d.open)d.scrollTop=0;});}
function closeStrategies(){const d=$("strategiesDialog");if(d.open)d.close();}
$("setupStrategies").onclick=openStrategies;$("thresholdHelp").onclick=openStrategies;

