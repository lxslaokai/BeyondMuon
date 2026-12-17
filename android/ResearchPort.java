package org.beyondmuon.research;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import java.net.SocketTimeoutException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Bound only to the app's bundled top frame. Never forwards a credential or raw exception. */
final class ResearchPort extends WebMessagePort.WebMessageCallback {
    private final Activity activity;
    private final WebMessagePort port;
    private final KeyVault vault;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private AlertDialog dialog;
    private ResearchClient active;
    private int job, snapshot, confirming;
    private String topic;
    private JSONArray papers;
    private boolean closed;

    ResearchPort(Activity a,WebMessagePort p) {
        activity=a; port=p; vault=new KeyVault(a);
        port.setWebMessageCallback(this,main);
    }

    private void send(int id,String type,String field,Object value) {
        if (closed || activity.isFinishing()) return;
        try {
            JSONObject result=new JSONObject().put("id",id).put("type",type).put(field,value);
            port.postMessage(new WebMessage(result.toString()));
        } catch (JSONException | IllegalStateException ignored) { /* The Activity may be closing. */ }
    }
    private void status() { send(0,"status","key",vault.status()); }
    private void fail(int id,String message) { send(id,"error","message",message); }
    private AlertDialog.Builder prompt() {
        boolean light=activity.getResources().getBoolean(R.bool.light);
        return new AlertDialog.Builder(activity,light ? android.R.style.Theme_Material_Light_Dialog_Alert : android.R.style.Theme_Material_Dialog_Alert);
    }
    private String storedKey() throws ResearchClient.Failure {
        try {return vault.read();}
        catch(Exception e){throw new ResearchClient.Failure("无法读取已保存的密钥，请重新设置。");}
    }
    private void checkKey() {
        if (closed || active!=null || activity.isFinishing()) return;
        ResearchClient request=new ResearchClient();active=request;
        dialog=prompt().setTitle("正在检测密钥").setMessage("等待 DeepSeek 开放平台响应…")
                .setNegativeButton("取消",(d,w)->{if(active==request)stop();})
                .setOnCancelListener(d->{if(active==request)stop();}).show();
        Runnable timer=()->{if(active==request){stop();checkResult("检测超时，请检查网络后重试。");}};
        main.postDelayed(timer,32000);
        worker.execute(()->{
            String message;
            try {
                message=request.checkKey(storedKey())
                        ? "密钥验证通过，账户可用。此检测未调用模型，不代表报告一定能生成。"
                        : "密钥验证通过，账户当前不可用。请在开放平台核对余额和账户状态。";
            } catch(ResearchClient.Failure e){message=e.getMessage();}
            catch(JSONException e){message="账户响应格式异常，无法判断密钥是否有效。";}
            catch(Exception e){message="无法连接 DeepSeek，请检查网络。尚未验证密钥。";}
            final String result=message;
            main.post(()->{
                main.removeCallbacks(timer);
                if(closed || active!=request)return;
                active=null;checkResult(result);
            });
        });
    }
    private void checkResult(String text){
        if(closed || activity.isFinishing())return;
        dialog.dismiss();
        dialog=prompt().setTitle("密钥检测结果").setMessage(text).setPositiveButton("知道了",null)
                .setNeutralButton("更换密钥",(d,w)->dialog=vault.configure(activity,this::status)).show();
    }
    private void stop() {
        ResearchClient prior=active; active=null; job=0;
        if (prior!=null) prior.cancel();
    }
    void close() {
        closed=true; stop(); main.removeCallbacksAndMessages(null);
        if (dialog!=null) dialog.dismiss();
        worker.shutdownNow(); port.close();
    }

    @Override public void onMessage(WebMessagePort source,WebMessage message) {
        if (closed || source!=port || message.getData()==null || message.getData().length()>2048) return;
        try {
            JSONObject in=new JSONObject(message.getData());
            String op=in.optString("op");int id=in.optInt("id",0);
            if ("status".equals(op)) { status();return; }
            if ("cancel".equals(op)) {
                if (id>0 && confirming==id) { confirming=0;dialog.dismiss(); }
                if (id>0 && job==id) stop();
                return;
            }
            if (activity.isFinishing() || !activity.hasWindowFocus() || (dialog!=null && dialog.isShowing()) || active!=null) {
                fail(id,"请回到应用，待当前操作结束后重试。");return;
            }
            if ("configure".equals(op)) { dialog=vault.configure(activity,this::status);return; }
            if ("checkKey".equals(op)) {
                if ("none".equals(vault.status())) {status();return;}
                dialog=prompt().setTitle("检测 DeepSeek 密钥？")
                        .setMessage("用当前密钥向 api.deepseek.com 查询账户可用状态。不调用模型，不发送检索词、文献或笔记，不保存余额。")
                        .setNegativeButton("取消",null).setPositiveButton("确认检测",(d,w)->checkKey()).show();
                return;
            }
            if (id<1) return;
            if ("search".equals(op)) {
                papers=null;topic=null;snapshot=0;
                String q=in.optString("query","").trim();
                if (q.isEmpty() || q.length()>160 || q.matches("(?is).*(sk-[a-z0-9_-]{12,}|[\\p{Cntrl}]).*")) {
                    fail(id,"请检查检索词，不要输入密钥。");return;
                }
                execute(id,q,null);
            } else if ("report".equals(op)) {
                if (papers==null || papers.length()==0 || snapshot!=in.optInt("snapshot",-1)) {
                    fail(id,"本次检索已失效，请重新查文献。");return;
                }
                if ("none".equals(vault.status())) { status();fail(id,"请先设置 DeepSeek 密钥。");return; }
                confirming=id;
                dialog=prompt()
                        .setTitle("用 DeepSeek 生成报告？")
                        .setMessage("检索词："+topic+"\n\n将发送检索词和本次 "+papers.length()+" 条题录的标题、年份、刊名。不发送笔记或其他记录。\n\n使用 "+ResearchClient.MODEL_NAME+"，可能产生 API 费用。")
                        .setNegativeButton("取消",(d,w)->fail(id,"未发送给模型。"))
                        .setOnCancelListener(d->fail(id,"未发送给模型。"))
                        .setOnDismissListener(d->{if (confirming==id) confirming=0;})
                        .setPositiveButton("确认生成",(d,w)->{if (confirming==id) execute(id,topic,papers);}).show();
            }
        } catch (JSONException ignored) { /* No executable messages outside the protocol. */ }
    }

    private void execute(int id,String query,JSONArray sources) {
        if (closed || active!=null) return;
        ResearchClient request=new ResearchClient(); active=request;job=id;
        Runnable timer=()->{if (active==request) { stop();fail(id,"连接超时，请稍后重试。"); }};
        main.postDelayed(timer,sources==null ? 32000 : 75000);
        worker.execute(()->{
            Object value=null;String error=null;boolean auth=false;
            try {
                if (sources==null) value=request.search(query);
                else value=request.generate(query,sources,storedKey());
            } catch (ResearchClient.Failure e) { error=e.getMessage();auth=e.status==401 || e.status==403; }
            catch (SocketTimeoutException e) { error="连接超时，请稍后重试。"; }
            catch (JSONException e) { error=sources==null ? "题录格式有误，请重试。" : "报告不完整或引用无效，未保存该结果。"; }
            catch (Exception e) { error="暂时无法连接 "+(sources==null ? "Crossref" : "DeepSeek")+"，请检查网络或切换到本机检索。"; }
            final String problem=error;final Object result=value;final boolean rejected=auth;
            main.post(()->{
                main.removeCallbacks(timer);
                if (closed || active!=request) return;
                active=null;job=0;
                if (problem!=null) { send(id,rejected?"authError":"error","message",problem);return; }
                if (sources==null) {
                    papers=(JSONArray)result;topic=query;snapshot=id;
                    send(id,"results","papers",papers);
                } else send(id,"report","report",result);
            });
        });
    }
}
