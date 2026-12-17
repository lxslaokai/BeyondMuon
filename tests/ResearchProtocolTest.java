package org.beyondmuon.research;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Run with Android's own org.json via app_process on a dedicated test emulator. Never packaged. */
public final class ResearchProtocolTest {
    static void check(boolean condition) { if (!condition) throw new AssertionError(); }
    static JSONObject reply(Object id,String text,String finish) throws Exception {
        JSONObject lead=new JSONObject().put("paper",id).put("text",text);
        JSONObject result=new JSONObject().put("leads",new JSONArray().put(lead)).put("next","Check original");
        JSONObject msg=new JSONObject().put("content",result.toString());
        return new JSONObject().put("choices",new JSONArray().put(new JSONObject().put("finish_reason",finish).put("message",msg)));
    }
    static void reject(JSONObject response) throws Exception {
        try { ResearchClient.verifiedReport(response,1); throw new AssertionError("unverified report"); }
        catch (JSONException expected) { }
    }
    public static void main(String[] args) throws Exception {
        JSONObject p=new JSONObject().put("title",new JSONArray().put("<b>Matrix</b> method")).put("DOI","10.1234/a");
        JSONArray rows=new JSONArray().put(p).put(p).put(new JSONObject(p.toString()).put("DOI","https://invalid"));
        JSONArray papers=ResearchClient.papers(new JSONObject().put("message",new JSONObject().put("items",rows)));
        check(papers.length()==1 && "Matrix method".equals(papers.getJSONObject(0).getString("title")));
        papers.getJSONObject(0).put("note","PRIVATE_NOTE").put("secret","PRIVATE_KEY_SENTINEL");
        JSONObject prompt=ResearchClient.prompt("matrix",papers);
        check(!prompt.toString().contains("PRIVATE_") && !prompt.toString().contains("10.1234"));
        check(prompt.getJSONArray("messages").length()==2 && prompt.getString("model").equals("deepseek-flash"));
        check("json_object".equals(prompt.getJSONObject("response_format").getString("type")));
        check("disabled".equals(prompt.getJSONObject("thinking").getString("type")) && !prompt.getBoolean("stream"));
        System.out.println("PASS: synthetic Crossref fields, DOI validation, deduplication, prompt whitelist");
        check(ResearchClient.verifiedReport(reply(1,"Read methods","stop"),1).getJSONArray("leads").length()==1);
        reject(reply(2,"Unknown source","stop"));reject(reply(0,"Zero","stop"));reject(reply(1.5,"Fraction","stop"));
        reject(reply(1,"https://invalid.example/","stop"));reject(reply(1,"10.1234/x","stop"));reject(reply(1,"[3]","stop"));
        reject(reply(1,"Incomplete","length"));reject(reply(1,"","stop"));
        System.out.println("PASS: synthetic model response, valid ID, invalid citations, links, empty and truncated output");
    }
}
