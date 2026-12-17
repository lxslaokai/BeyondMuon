package org.beyondmuon.research;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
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
    private JSONObject report;
    private int picker, fileJob;
    private String markdown;
    private JSONArray base;
    private static final int IMPORT=81,EXPORT=82;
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
        if (closed || source!=port || message.getData()==null || message.getData().length()>240000) return;
        try {
            JSONObject in=new JSONObject(message.getData());
            String op=in.optString("op");int id=in.optInt("id",0);
            if ("status".equals(op)) { status();return; }
            if ("cancel".equals(op)) {
                if (id>0 && confirming==id) { confirming=0;dialog.dismiss(); }
                if (id>0 && job==id) stop();
                if (id>0 && fileJob==id)clearPicker();
                return;
            }
            if (activity.isFinishing() || !activity.hasWindowFocus() || (dialog!=null && dialog.isShowing()) || active!=null || picker!=0) {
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
            if ("pdf".equals(op)||"manual".equals(op)||"export".equals(op)){
                boolean export="export".equals(op);
                int origin=in.optInt("snapshot",0);
                if(!export&&origin!=0&&origin!=snapshot){fail(id,"资料已变更，请重新选择。");return;}
                JSONArray list=origin==0?new JSONArray():papers;
                if(!export&&list.length()>=8){fail(id,"每组最多 8 份资料。");return;}
                if("manual".equals(op)){
                    try{append(id,list,Reading.manual(in.getString("title"),in.getInt("page"),in.getString("text")));}
                    catch(Exception e){fail(id,"请填写题名、页码和至少 12 个字符的摘录。");}
                    return;
                }
                if(!export&&Build.VERSION.SDK_INT<35){fail(id,"自动提取需要 Android 15 或以上，请使用手动摘录。");return;}
                markdown=export?in.optString("text",""):null;
                if(export&&(markdown.isEmpty()||markdown.length()>180000)){markdown=null;fail(id,"内容过长或为空，请改用复制。");return;}
                base=list;fileJob=id;picker=export?EXPORT:IMPORT;
                Intent intent=new Intent(export?Intent.ACTION_CREATE_DOCUMENT:Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(export?"text/markdown":"application/pdf");
                if(export)intent.putExtra(Intent.EXTRA_TITLE,"BeyondMuon-"+System.currentTimeMillis()+".md");
                try{activity.startActivityForResult(intent,picker);}catch(Exception e){clearPicker();fail(id,"无法打开系统文件选择器。");}
                return;
            }
            if ("search".equals(op)) {
                papers=null;topic=null;snapshot=0;report=null;
                String q=in.optString("query","").trim();
                if (q.isEmpty() || q.length()>160 || q.matches("(?is).*(sk-[a-z0-9_-]{12,}|[\\p{Cntrl}]).*")) {
                    fail(id,"请检查检索词，不要输入密钥。");return;
                }
                execute(id,q,null,-1,"");
            } else if ("report".equals(op)||"open".equals(op)||"ask".equals(op)) {
                if (papers==null || papers.length()==0 || snapshot!=in.optInt("snapshot",-1)) {
                    fail(id,"本次检索已失效，请重新查文献。");return;
                }
                if("open".equals(op)){
                    int n=in.optInt("paper",0);if(n<1||n>papers.length()){fail(id,"来源编号无效。");return;}
                    execute(id,topic,papers,n-1,"");return;
                }
                boolean ask="ask".equals(op);String question=ask?in.optString("question","").trim():"";
                if(ask&&(question.isEmpty()||question.length()>300||question.matches("(?is).*(sk-[a-z0-9_-]{12,}|[\\p{Cntrl}]).*")||report==null||!report.has("turns")||report.getJSONArray("turns").length()>=6)){
                    fail(id,"请检查追问内容及轮次，勿输入密钥。");return;
                }
                if ("none".equals(vault.status())) { status();fail(id,"请先设置 DeepSeek 密钥。");return; }
                int count=Reading.payload(topic,papers,null,"").getJSONObject("evidence").length();
                String detail=count==0?"本次 "+papers.length()+" 条题录的标题、年份、刊名":
                        "相关标题及 "+count+" 个片段（含已导入的 PDF 或手动摘录，不含文件本身）";
                confirming=id;
                dialog=prompt()
                        .setTitle(ask?"发送追问给 DeepSeek？":"用 DeepSeek 生成报告？")
                        .setMessage("主题："+topic+"\n\n将发送主题、"+detail+(ask?"、本次问题、报告及最近两轮问答":"")+"。不发送笔记或其他记录。\n\n使用 "+ResearchClient.MODEL_NAME+"，可能产生 API 费用。")
                        .setNegativeButton("取消",(d,w)->fail(id,"未发送给模型。"))
                        .setOnCancelListener(d->fail(id,"未发送给模型。"))
                        .setOnDismissListener(d->{if (confirming==id) confirming=0;})
                        .setPositiveButton(ask?"确认追问":"确认生成",(d,w)->{if (confirming==id) execute(id,topic,papers,-1,question);}).show();
            }
        } catch (JSONException ignored) { /* No executable messages outside the protocol. */ }
    }

    private void clearPicker(){picker=0;fileJob=0;markdown=null;base=null;}
    private void append(int id,JSONArray original,JSONObject item)throws JSONException{
        JSONArray next=new JSONArray(original.toString());
        for(int i=0;i<next.length();i++)if(next.getJSONObject(i).getJSONArray("parts").toString().equals(item.getJSONArray("parts").toString())){fail(id,"该摘录已存在。");return;}
        if(next.length()==0)topic=item.getString("title");
        papers=next.put(item);snapshot=id;report=null;send(id,"results","papers",papers);
    }
    void picked(int code,Uri uri){
        if(closed||picker==0||picker!=code)return;
        int id=fileJob;String text=markdown;JSONArray original=base;
        if(uri==null||!"content".equals(uri.getScheme())){clearPicker();fail(id,"已取消文件操作。");return;}
        worker.execute(()->{
            JSONObject item=null;String error=null;
            try{
                if(code==EXPORT)StudyFiles.write(activity,uri,text);
                else item=StudyFiles.read(activity,uri,original.length()+1);
            }catch(ResearchClient.Failure e){error=e.getMessage();}
            catch(Exception e){error=code==EXPORT?"无法写入，请改用复制。":"无法解析 PDF，请检查加密或损坏情况。";}
            final JSONObject result=item;final String problem=error;
            main.post(()->{
                if(closed||id!=fileJob)return;clearPicker();
                if(problem!=null){fail(id,problem);return;}
                if(code==EXPORT){send(id,"saved","ok",true);return;}
                try{append(id,original,result);}catch(JSONException ex){fail(id,"资料格式异常。");}
            });
        });
    }
    private void execute(int id,String query,JSONArray sources,int index,String question) {
        if (closed || active!=null) return;
        ResearchClient request=new ResearchClient(); active=request;job=id;
        JSONObject prior=report;
        Runnable timer=()->{if (active==request) { stop();fail(id,"连接超时，请稍后重试。"); }};
        main.postDelayed(timer,sources==null ? 32000 : 75000);
        worker.execute(()->{
            Object value=null;String error=null;boolean auth=false;
            try {
                if (sources==null) value=request.search(query);
                else if(index>=0)value=request.open(sources,index);
                else value=request.generate(query,sources,storedKey(),prior,question);
            } catch (ResearchClient.Failure e) { error=e.getMessage();auth=e.status==401 || e.status==403; }
            catch (SocketTimeoutException e) { error="连接超时，请稍后重试。"; }
            catch (JSONException e) { error=sources==null||index>=0 ? "来源格式有误，请重试。" : "报告不完整或引用无效，未保存该结果。"; }
            catch (Exception e) { error="暂时无法连接 "+(sources==null ? "Crossref" : index>=0?"Europe PMC":"DeepSeek")+"，请检查网络或切换到本机检索。"; }
            final String problem=error;final Object result=value;final boolean rejected=auth;
            main.post(()->{
                main.removeCallbacks(timer);
                if (closed || active!=request) return;
                active=null;job=0;
                if (problem!=null) { send(id,rejected?"authError":"error","message",problem);return; }
                if (sources==null||index>=0) {
                    papers=(JSONArray)result;topic=query;snapshot=id;report=null;
                    send(id,"results","papers",papers);
                } else {report=(JSONObject)result;send(id,"report","report",result);}
            });
        });
    }
}
