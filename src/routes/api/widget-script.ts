import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

export const Route = createFileRoute("/api/widget-script")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const orgId = url.searchParams.get("org") ?? "";
        if (!z.string().uuid().safeParse(orgId).success) {
          return new Response("/* Invalid AI Operator org id */", {
            status: 400,
            headers: { "Content-Type": "application/javascript; charset=utf-8" },
          });
        }
        const origin = url.origin;
        const script = `(function(){
  var ORG_ID = ${JSON.stringify(orgId)};
  var API_BASE = ${JSON.stringify(origin)};
  if (window.__aiOperatorWidgetLoaded) return;
  window.__aiOperatorWidgetLoaded = true;
  var visitorId = localStorage.getItem("ai_op_vid") || ("v_" + Math.random().toString(36).slice(2, 11));
  localStorage.setItem("ai_op_vid", visitorId);
  var btn = document.createElement("button");
  btn.textContent = "AI Chat";
  btn.setAttribute("aria-label", "Open AI Operator Chat");
  btn.style.cssText = "position:fixed;right:20px;bottom:20px;z-index:99999;background:#16a34a;color:#fff;border:none;border-radius:10px;padding:12px 18px;font:600 13px sans-serif;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.22)";
  var panel = document.createElement("div");
  panel.style.cssText = "position:fixed;right:20px;bottom:74px;z-index:99999;width:340px;max-width:calc(100vw - 32px);height:440px;background:#fff;color:#111;border:1px solid #e5e7eb;border-radius:12px;display:none;flex-direction:column;overflow:hidden;box-shadow:0 18px 48px rgba(0,0,0,0.22);font-family:sans-serif";
  panel.innerHTML = '<div style="padding:12px 14px;background:#111;color:#fff;display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:13px"><span id="aio-title">AI Operator</span><button id="aio-close" style="background:none;border:none;color:#fff;cursor:pointer;font-size:16px">×</button></div><div id="aio-msgs" style="flex:1;overflow-y:auto;padding:12px;font-size:13px;line-height:1.5;background:#fafafa"></div><form id="aio-form" style="display:flex;gap:6px;padding:10px;border-top:1px solid #e5e7eb;background:#fff"><input id="aio-input" placeholder="Savolingizni yozing..." style="flex:1;padding:8px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;outline:none"/><button type="submit" style="padding:8px 12px;background:#16a34a;color:#fff;border:none;border-radius:6px;font-weight:600;cursor:pointer;font-size:12px">Send</button></form>';
  document.body.appendChild(btn);
  document.body.appendChild(panel);
  fetch(API_BASE + "/api/widget?org=" + encodeURIComponent(ORG_ID)).then(function(r){return r.json()}).then(function(cfg){
    if(cfg && cfg.welcomeTitle) document.getElementById("aio-title").textContent = cfg.welcomeTitle;
    if(cfg && cfg.primaryColor) btn.style.background = cfg.primaryColor;
  }).catch(function(){});
  function addMsg(role, text){
    var box = document.getElementById("aio-msgs");
    var div = document.createElement("div");
    div.style.cssText = "margin-bottom:8px;padding:8px 10px;border-radius:8px;max-width:85%;word-break:break-word;" + (role === "user" ? "margin-left:auto;background:#dcfce7;color:#052e16;" : "background:#fff;border:1px solid #e5e7eb;");
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }
  btn.onclick = function(){ panel.style.display = panel.style.display === "none" ? "flex" : "none"; };
  document.getElementById("aio-close").onclick = function(){ panel.style.display = "none"; };
  document.getElementById("aio-form").onsubmit = function(e){
    e.preventDefault();
    var inp = document.getElementById("aio-input");
    var txt = inp.value.trim();
    if(!txt) return;
    inp.value = "";
    addMsg("user", txt);
    fetch(API_BASE + "/api/widget", {
      method: "POST",
      headers: {"Content-Type":"application/json"},
      body: JSON.stringify({ organizationId: ORG_ID, visitorId: visitorId, message: txt })
    }).then(function(r){return r.json()}).then(function(d){
      addMsg("assistant", (d && d.reply) || "Error connecting to AI Operator.");
    }).catch(function(){ addMsg("assistant", "Connection error."); });
  };
})();`;
        return new Response(script, {
          status: 200,
          headers: {
            "Content-Type": "application/javascript; charset=utf-8",
            "Cache-Control": "public, max-age=300",
          },
        });
      },
    },
  },
});
