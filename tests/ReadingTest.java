package org.beyondmuon.research;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;

public final class ReadingTest {
    static void check(boolean b){if(!b)throw new AssertionError();}
    public static void main(String[] args) throws Exception {
        JSONObject p=new JSONObject().put("DOI","10.1234/abcd").put("title",new JSONArray().put("Study"))
                .put("abstract","<jats:p>A &amp; B in a trial.</jats:p>");
        JSONArray papers=ResearchClient.papers(new JSONObject().put("message",new JSONObject().put("items",new JSONArray().put(p))));
        JSONObject first=papers.getJSONObject(0);
        check("A & B in a trial.".equals(first.getJSONArray("parts").getJSONObject(0).getString("text")));
        String xml="<article><front><article-meta><article-id pub-id-type='doi'>10.1234/abcd</article-id></article-meta></front>"
                +"<body><sec><p>Reported results of <b>this trial</b> in the body of the paper.</p></sec></body></article>";
        JSONObject enriched=Reading.enrich(first,"PMC1234",xml);
        check(enriched.getJSONArray("parts").length()==2 && first.getJSONArray("parts").length()==1);
        for(String bad:new String[]{xml.replace("abcd","efgh"),"<!DOCTYPE article [<!ENTITY a 'x'>]>"+xml}){
            try{Reading.enrich(first,"PMC1234",bad);throw new AssertionError();}catch(ResearchClient.Failure expected){}
        }
        System.out.println("PASS: JATS, abstract, XML identity, unsafe XML refused, original snapshot intact");
        papers.put(Reading.manual("A separate example",7,"Hypothesis and independent observations for further study."));
        first.put("note","PRIVATE");
        JSONObject payload=Reading.payload("Matrix",papers,null,"");
        check(!payload.toString().contains("PRIVATE")&&payload.getJSONObject("evidence").has("2.1"));
        JSONObject point=new JSONObject().put("text","Compare results").put("refs",new JSONArray().put("1.1").put("2.1"));
        JSONObject raw=new JSONObject();for(String field:new String[]{"comparison","limitations","hypothesis","test"})raw.put(field,point);
        JSONObject report=Reading.verify(raw,payload,null,"");
        for(String bad:new String[]{"[\"1.1\"]","[\"1.1\",\"1.1\"]","[\"1.1\",\"2.9\"]","[\"2.1\",1]"}){
            raw.put("comparison",new JSONObject().put("text","x").put("refs",new JSONArray(bad)));
            try{Reading.verify(raw,payload,null,"");throw new AssertionError();}catch(JSONException expected){}
        }
        JSONObject updated=Reading.verify(point,payload,report,"question A");
        check(report.getJSONArray("turns").length()==0&&Reading.payload("topic",papers,updated,"question B").toString().contains("question A"));
        System.out.println("PASS: evidence IDs, cross-source comparison, whitelisted fields, bounded follow-up context");
    }
}
