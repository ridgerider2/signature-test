// Xert What's My Signature Companion — personal client, PKCE, Bluetooth Cycling Power Service
const CLIENT_ID = "";
const API = "https://www.xertonline.com";
const REDIRECT = location.origin + "/callback";
const SCOPES = "profile activities:write fitness:write";
const $ = id => document.getElementById(id);
const enc = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = n => enc(crypto.getRandomValues(new Uint8Array(n)));
let EngineClass = null, resetting = false, signatureUploading = false;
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
    $("status").textContent = s
}
function conn(s) {
    $("connection").textContent = s
}
function showNum(id, v, suffix="") {
    $(id).textContent = (v == null || !Number.isFinite(Number(v))) ? "—" : Math.round(v) + suffix;
}
function setPhase(p) {
    phase = p;
    $("effortPanel").classList.toggle("hidden",p!=="TP_TEST");
    $("skipHint").classList.add("hidden");
    if(p!=="TP_TEST") $("dialValue").textContent="—";
    const names = {
        WARMUP: ["Warm-up", "Ride easily while you get settled. When ready, begin the ten-minute lower-threshold assessment."],
        LTP_TEST: ["Lower threshold test", "Over ten minutes, gradually increase to the hardest effort at which you can still talk comfortably without gasping. Hold it steady for the final three minutes. The test advances automatically when successful."],
        PEAK_TEST: ["Peak power sprints", "Complete five all-out five-second sprints, with a couple of minutes of recovery between efforts. After the final sprint, continue to the threshold test."],
        TP_TEST: ["Threshold power test", "Begin at a hard but sustainable power that you expect to maintain for two to five minutes or longer. Avoid starting too hard. Maintain a relatively steady effort until fatigue causes your power to decline despite your best effort. If necessary, recover below threshold and repeat. The goal is an above-threshold effort to failure. The final few seconds will be particularly challenging. Continue until you can no longer sustain the effort despite trying your best. Stop for unusual symptoms such as chest pain or dizziness."],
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
    localStorage.setItem("xert_sig_tokens", JSON.stringify({
        token,
        refreshToken,
        expiresAt
    }));
}
async function login() {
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
    history.replaceState({}, "", "/");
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
    conn("Xert connected");
    $("connectStatus").textContent = "Authorized. Loading Xert's signed test engine…";
    $("bleConnect").disabled = simulation;
    $("disconnect").disabled = false;
    await ensureToken();
    const sdkInfo = await api("/oauth/v2/sdk");
    const {default: loadXert} = await import(sdkInfo.url);
    const xert = await loadXert();
    EngineClass = xert.WmsigEngine;
    if(!simulation) engine = new EngineClass();
    $("connectStatus").textContent = "Xert connected. Pair your Bluetooth power meter.";
    $("start").disabled = simulation ? running || records.length > 0 : !characteristic;
    say("Xert engine loaded. Connect a Cycling Power Service meter.");
}
async function connectBLE() {
    if (!navigator.bluetooth)
        throw new Error("Web Bluetooth is unavailable. Use desktop Chrome or Edge on localhost.");
    device = await navigator.bluetooth.requestDevice({
        filters: [{
            services: ["cycling_power"]
        }],
        optionalServices: ["heart_rate"]
    });
    device.addEventListener("gattserverdisconnected", () => {
        characteristic = null;
        $("bleConnect").disabled = simulation;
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
    say("Power meter connected. Check live watts before starting.");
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
        say((simulation?"Simulation":"Xert")+" phase changed to " + r.state.replace("_", " ") + ".");
    }
    const increasing=r.state === "TP_TEST" && (r.raises > raised || (simulation && r.raises > 0));
    $("dial").style.setProperty("--dialColor",increasing?"#b78af2":f<.5?"#68c88c":f<.75?"#e4c64f":"#f16d6d");
    $("effortNote").textContent=r.state!=="TP_TEST"?"Effort dial is for threshold testing.":increasing?"Max effort: you are raising your TP":r.stalled?"Recovered — try again or finish.":f>=.99?"At or near MPA":"";
    if (increasing) {
        raised = r.raises;
        say("Max effort: you are raising your threshold power.");
    }
    if (r.state === "LTP_TEST" && r.timeLeft != null) {
        $("timer").textContent = clock(r.timeLeft);
        $("timerLabel").textContent = r.steady ? "Hold steady" : "Time remaining";
    } else if (r.state === "TP_TEST" && r.stalled) {
        $("next").disabled = false;
        say("Xert reports the effort has stalled. Recover or choose Continue to finish the test.");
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
        $("next").disabled = !r.stalled || !!thresholdReady;
        $("next").textContent = "Finish threshold test";
    }
    updateGuidance(r, watts);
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
    $("validation").textContent="";
    saveRide();
    if(!simulation) downloadRide(false);
    $("applyYes").disabled = $("applyNo").disabled = practice || simulation;
    $("finishCard").classList.remove("hidden");
    $("next").disabled = true;
    $("stop").disabled = true;
    $("rPP").textContent = Math.round(r.pp || 0) + " W";
    $("rTP").textContent = r.tp == null ? "Not established" : Math.round(r.tp) + " W";
    $("rHIE").textContent = r.hie == null ? "Not established" : Number(r.hie).toFixed(1) + " kJ";
    $("rLTP").textContent = r.ltp == null ? "Not established" : Math.round(r.ltp) + " W";
    $("resultNote").textContent = simulation ? "Simulation complete. Illustrative results only; no upload." : r.tpSuccess === false ? "Xert reports the threshold test did not reach its signature limit. The result may be too low; review before applying." : r.ppSkipped ? "Sprints were skipped. Xert marks this signature as an estimate." : "Xert engine test complete. Review the values before uploading.";
}
async function upload(apply) {
    if (simulation) { say("Simulation uploads are disabled."); return; }
    if (practice) { say("Practice mode: upload blocked."); return; }
    if (signatureUploading || testUploading || resetting) return;
    signatureUploading = true;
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
        $("uploadStatus").textContent = "Upload accepted; waiting for server replay…";
        await verifyUpload(d,r,apply);
        $("applyYes").disabled = $("applyNo").disabled = true;
    } catch (e) {
        $("uploadStatus").textContent = "Upload error: " + e.message;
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
$("xertConnect").addEventListener("click", () => login().catch(e => say(e.message)));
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
    if (simulation || !engine || !running)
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
        say(simulation?"Simulation stopped. Reset to start again.":"Recording stopped. Download backups or use Test Upload for an ordinary activity."); if(simulation) $("simPause").disabled=true;
        if (engine) {
            engine.delete();
            engine = null;
        }
    }
}
);
$("applyYes").addEventListener("click", () => upload(true));
$("applyNo").addEventListener("click", () => upload(false));
$("disconnect").addEventListener("click", () => {
    localStorage.removeItem("xert_sig_tokens");
    token = refreshToken = null;
    expiresAt = 0;
    conn("Disconnected");
    $("connectStatus").textContent = "Local token removed. You can also revoke this app under Xert → Integrations → Connected Apps.";
}
);

let practice=$("practice").checked, sprintStart=0, recoveryUntil=0, previousSprints=0, previousPhase="", thresholdReady=0;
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
 if(simulation){say("Simulation data cannot be exported as an activity.");return;}
 let b=records.length?{records,marks,lastResult,practice}:JSON.parse(localStorage.getItem(backupKey)||"null");
 if(!b?.records?.length){say("No saved ride");return;}
 downloadFile(fit?makeFit(b.records):new Blob([JSON.stringify(b)],{type:"application/json"}),`Xert-${b.records[0].t}.${fit?"fit":"json"}`);
}
function updateGuidance(r,w){
 const now=simulation ? simEpoch+records.length : Date.now()/1000;
 $("elapsed").textContent=clock(records.length);
 if (!$("backupStatus").textContent.startsWith("BACKUP FAILED")) $("backupStatus").textContent=simulation?"Simulation — no activity saved":"Recording is working";
 drawPower();
 if(!simulation && Date.now()-hrTime>=5000)$("hr").textContent="—";
 if(previousPhase!==r.state){sprintStart=0; recoveryUntil=0; if(r.state==="TP_TEST")thresholdReady=now; previousPhase=r.state;}
 $("thresholdBegin").disabled=!(running && r.state==="TP_TEST" && thresholdReady);
 if(r.state==="PEAK_TEST"){
 const n=r.sprintsDone||0;
 if(n>previousSprints){recoveryUntil=now+120;sprintStart=0;previousSprints=n;}
 if(r.ppSuccess || n>=5){$("timerLabel").textContent="Recover"; $("timer").textContent=clock(Math.max(0,now-(recoveryUntil-120))); $("instructions").textContent="Recover fully before beginning the threshold test. Continue when you feel ready.";}
 else if(now<recoveryUntil){$("timerLabel").textContent="Recover";$("instructions").textContent="Recover easily. Next sprint in "+clock(recoveryUntil-now);$("timer").textContent=clock(recoveryUntil-now);}
 else if(w>Math.max(250,(r.tp||150)*1.7) && !sprintStart){sprintStart=now;}
 if(!(r.ppSuccess || n>=5) && sprintStart && now>=recoveryUntil){$("timerLabel").textContent="Sprint!";let sec=Math.min(5,Math.floor(now-sprintStart)+1);$("instructions").textContent="SPRINT! "+sec+"/5 seconds (power-based cue; Xert confirms count).";$("timer").textContent=clock(5-sec);if(sec===5){sprintStart=0;recoveryUntil=now+120;}}
 else if(!(r.ppSuccess || n>=5) && now>=recoveryUntil){$("timerLabel").textContent="Ready";$("instructions").textContent="Ready: select a gear that avoids spinning out, then sprint for five seconds.";$("timer").textContent="Ready";}
 $("skipHint").classList.toggle("hidden", !(n>=3 && n<5 && !r.ppSuccess));
 }else if(r.state==="TP_TEST"){
 $("timerLabel").textContent=thresholdReady?"Recover":"Threshold effort";
 $("timer").textContent=thresholdReady?clock(now-thresholdReady):"Active";
 if(thresholdReady){$("instructions").textContent="Recover easily before threshold effort. When ready press Begin threshold effort.";}
 }else if(r.state!=="LTP_TEST"){$("timer").textContent="—";$("timerLabel").textContent="Phase timer";}
 $("timerLabel").classList.toggle("cue",["Hold steady","Sprint!"].includes($("timerLabel").textContent));
}
$("downloadFit").onclick=()=>downloadRide(true);
$("downloadJson").onclick=()=>downloadRide(false);
$("practice").onchange=e=>{practice=e.target.checked;};
$("thresholdBegin").onclick=()=>{if(simulation || !running || phase!=="TP_TEST" || !thresholdReady)return; thresholdReady=0; $("thresholdBegin").disabled=true;$("instructions").textContent=thresholdInstructions;};
$("start").addEventListener("click",()=>{$("practice").disabled=true;});

// Explicit ordinary activity upload, independent of signature completion.
let testUploading=false;
$("testUpload").onclick=async()=>{
 const status=$("testStatus");
 if(simulation){status.textContent="Simulation uploads are disabled.";return;}
 if(testUploading || signatureUploading || resetting)return;
 if(running){status.textContent="Stop recording before test upload.";return;}
 try{
 const b=records.length?{records,marks,lastResult,practice}:JSON.parse(localStorage.getItem(backupKey)||"null");
 if(!b?.records?.length)throw new Error("No recorded ride available.");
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
 const body=await response.text();
 status.textContent=`HTTP ${response.status}: ${body || response.statusText}. ${response.ok?"Request accepted; verify processing in Xert before retrying.":"Request failed; backup retained."}`;
 }catch(e){status.textContent="Test upload error: "+e.message+". Check Xert before retrying.";}
 finally{testUploading=false;$("testUpload").disabled=false;}
};

// Reset only ride state; preserve authorization and Bluetooth subscription.
$("newRide").onclick=()=>{
 if(simulation){if(running){say("Stop simulation first.");return;} resetSim();return;}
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
  records=[];marks=[];lastResult=null;raised=0;applySignature=false;fitBlob=null;
  lastSecond=0;lastWatts=0;sprintStart=0;recoveryUntil=0;previousSprints=0;previousPhase="";thresholdReady=0;
  practice=$("practice").checked;$("practice").disabled=false;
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

const thresholdInstructions='Begin at a hard but sustainable power that you expect to maintain for two to five minutes or longer. Avoid starting too hard. Maintain a relatively steady effort until fatigue causes your power to decline despite your best effort. If necessary, recover below threshold and repeat. The goal is an above-threshold effort to failure. The final few seconds will be particularly challenging. Continue until you can no longer sustain the effort despite trying your best. Stop for unusual symptoms such as chest pain or dizziness.';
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
 ctx.fillStyle="#101923";ctx.fillRect(0,0,w,h);ctx.font="11px system-ui";ctx.fillStyle="#c2d2e0";
 let peak=100;for(const r of records)peak=Math.max(peak,r.watts);peak=Math.ceil(peak/50)*50;
 ctx.fillText(peak+" W",4,12);ctx.fillText("0",4,h-13);ctx.fillText("Power",44,12);
 const origin=records.length?records[0].t:0;
 const elapsed=records.length?Math.max(0,records[records.length-1].t-origin):0;
 const span=Math.max(2700,Math.ceil(elapsed/300)*300), x0=40, width=Math.max(1,w-x0-22);
 for(let t=0;t<=span;t+=300){const x=x0+t/span*width;ctx.strokeStyle="#293746";ctx.lineWidth=.5;ctx.beginPath();ctx.moveTo(x,15);ctx.lineTo(x,h-15);ctx.stroke();ctx.fillStyle="#c2d2e0";ctx.textAlign="center";ctx.fillText(clock(t),x,h-3);}ctx.textAlign="start";
 if(!records.length)return;ctx.strokeStyle="#65b7e8";ctx.lineWidth=1.4;ctx.beginPath();

 for(let i=0;i<records.length;i++){const r=records[i],x=x0+(r.t-origin)/span*width,y=h-15-r.watts/peak*(h-30);if(r.t<origin)continue;ctx.lineTo(x,y);}ctx.stroke();
}
window.addEventListener("resize",drawPower);drawPower();

// Fixed offline demonstration, isolated from activity storage and uploads.
let simulation=false, simEpoch=0, simPaused=false, simEnergy=22000;
const simProfile={tp:250,pp:1000,hie:22,ltp:190};
// Seconds: 5 min warmup, 10 min LTP, 10 min sprints, 11 min TP, 2 min cooldown.
function simPowerAt(n){
 if(n<300)return 110+60*n/300;
 if(n<900)return 135+55*Math.min(1,(n-300)/420);
 if(n<1500){let k=(n-900)%125, attempt=Math.floor((n-900)/125);return k>=10&&k<15?[920,960,980,1000,990][attempt]-25*(k-10):125;}
 if(n<1680)return 120;
 if(n<1860)return 320;
 if(n<1980)return 120;
 if(n<2160)return 365;
 if(n===2160)return 0;
 return 105;
}
class DemoEngine {
 constructor(){this.state='WARMUP';this.n=0;this.peak=0;}
 push(t,w){this.n++;if(this.n>900 && this.n<=1500 && w>250)this.peak=Math.max(this.peak,w);this.state=this.n>=2161?'COOLDOWN':this.n>=1500?'TP_TEST':this.n>=900?'PEAK_TEST':this.n>=300?'LTP_TEST':'WARMUP';}
 result(){let n=this.n,p=simProfile,done=n>=2161;let count=[915,1040,1165,1290,1415].filter(x=>n>=x).length;return {state:this.state,timeLeft:Math.max(0,900-n),steady:n>=720,pp:this.peak||null,sprintsDone:count,ppSuccess:count===5,tp:done?p.tp:null,hie:done?p.hie:null,ltp:n>=900?p.ltp:null,mpa:!this.peak?null:n<=1500?this.peak:p.tp+(this.peak-p.tp)*Math.max(0,simEnergy)/22000,f:n<1680?0:n<=1860?Math.min(.8,(n-1680)/180*.8):n<=1980?.8*(1980-n)/120:n<=2160?Math.min(1,(n-1980)/165):0,stalled:done,tpSuccess:done,raises:n>=2145&&n<=2160?1:0};}
 delete(){}
}
function resetSim(){clearInterval(tickTimer);running=false;if(engine)engine.delete();engine=null;records=[];marks=[];lastResult=null;raised=0;fitBlob=null;previousPhase='';previousSprints=0;sprintStart=0;recoveryUntil=0;thresholdReady=0;simPaused=false;simEnergy=22000;simEpoch=Math.floor(Date.now()/1000);$('simPause').textContent='Pause simulation';$('simPause').disabled=true;$('finishCard').classList.add('hidden');$('elapsed').textContent='00:00';$('timer').textContent='—';$('timerLabel').textContent='Phase timer';$('phaseProgress').style.width='0%';$('stop').disabled=true;$('thresholdBegin').disabled=true;for(const id of ['hr','livePower','watts','mpa','tp','pp','hie','ltp','dialValue'])$(id).textContent='—';setPhase('WARMUP');drawPower();$('start').disabled=false;$('simulation').disabled=true;say('Simulation ready. Press Start ride.');}
$('simulation').onchange=()=>{if(running||records.length||testUploading||signatureUploading){$('simulation').checked=simulation;say('Reset the current ride before switching modes.');return;}simulation=$('simulation').checked;$('simControls').classList.toggle('hidden',!simulation);for(const id of ['downloadFit','downloadJson','testUpload','hrConnect','xertConnect','disconnect','practice'])$(id).disabled=simulation; $('bleConnect').disabled=simulation||!EngineClass;if(simulation){resetSim();}else{engine=EngineClass?new EngineClass():null;$('start').disabled=!engine||!characteristic;$('disconnect').disabled=!token;}};
$('simPause').onclick=()=>{if(!running)return;simPaused=!simPaused;$('simPause').textContent=simPaused?'Resume simulation':'Pause simulation';};
const originalStart=startRide;
startRide=function(){if(simulation){if(running||records.length)return;simEnergy=22000;engine=new DemoEngine();simEpoch=Math.floor(Date.now()/1000);$('simulation').disabled=true;$('simPause').disabled=false;}originalStart();};
function simTick(){if(simPaused||!running)return;try{let n=records.length,w=simPowerAt(n);w=Math.max(0,Math.round(w+(w>0&&w<800?Math.sin(n*1.7)*3:0)));simEnergy=Math.max(0,Math.min(22000,simEnergy+(w>250?-(w-250):(250-w)*.45)));latestWatts=w;latestHR=Math.round(75+85*Math.min(1,w/250));$('livePower').textContent=w+' W';$('hr').textContent=latestHR+' bpm';recordSecond();if(n===899){simPaused=true;$('simPause').textContent='Resume simulation';setPhase('PEAK_TEST');$('instructions').textContent+=' Read these instructions, then select Resume simulation.';$('timerLabel').textContent='Get ready';$('timer').textContent='Paused';}else if(n>=900&&n<1500){const k=(n-900)%125; if(k>=10&&k<15){$('timerLabel').textContent='SPRINT!';$('instructions').textContent='SPRINT! '+(k-9)+'/5 seconds';}else if(n>=1415){$('timerLabel').textContent='Recover';$('timer').textContent=clock(n-1415);$('instructions').textContent='Recover fully before beginning the threshold test. Continue when you feel ready.';}else if(k<10||k>=120){$('timerLabel').textContent='Get ready';$('instructions').textContent='Get ready: select a gear that avoids spinning out.';}else{$('timerLabel').textContent='Recover';$('instructions').textContent=k<25?'SPRINT complete. Recover easily.':'Recover easily before the next sprint.';}}$('next').disabled=true;$('thresholdBegin').disabled=true;if(n>=1500&&n<2160){let recovery=n<1680||(n>=1860&&n<1980);thresholdReady=0;$('timerLabel').textContent=recovery?'Recover':'Threshold effort';$('timer').textContent=clock(n-(n<1680?1500:n<1860?1680:n<1980?1860:1980)+1);$('instructions').textContent=recovery?(n<1680?'Recover fully before beginning the threshold test. Continue when you feel ready.':'Recover easily before the next threshold effort.'):thresholdInstructions;if(n<1680)$('timer').textContent=clock(n-1415);}if(n===2160)say('Threshold effort complete — simulated failure.');if(records.length>=2280){running=false;clearInterval(tickTimer);$('simPause').disabled=true;finishReady(engine.result());say('Simulation complete.');}}catch(e){running=false;clearInterval(tickTimer);$('simPause').disabled=true;say('Simulation stopped: '+e.message);}}

// Public preview: simulation only. No authentication, hardware or upload controls.
$("simulation").checked=true; $("simulation").onchange(); $("simulation").disabled=true;
