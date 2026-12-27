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
        StringBuilder body=new StringBuilder();
        String[] sections={"Introduction","Introduction","Introduction","Introduction","Methods","Results","Ablation study","Limitations"};
        for(String name:sections)body.append("<sec><title>"+name+"</title><p>Long enough paragraph with a finding for "+name+".</p></sec>");
        JSONArray picked=Reading.enrich(first,"PMC1234",xml.replaceAll("<body>.*</body>","<body>"+body+"</body>")).getJSONArray("parts");
        check(picked.length()==5);
        for(int i=1;i<=4;i++)check(picked.getJSONObject(i).getString("label").equals("正文第 "+(i+4)+" 段 · "+sections[i+3]));
        System.out.println("PASS: later methods, results, ablation and limitations retain real paragraph positions");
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
        JSONObject contrast=new JSONObject(point.toString()).put("relation","insufficient")
                .put("quotes",new JSONArray().put("A & B in a trial.").put("independent observations"));
        raw.put("contrasts",new JSONArray().put(contrast));
        JSONObject compared=Reading.verify(raw,payload,null,"");
        check(compared.has("contrasts")&&compared.getJSONArray("contrasts").getJSONObject(0).getString("relation").equals("insufficient"));
        for(String key:new String[]{"relation","quotes","refs"}){
            JSONObject invalid=new JSONObject(contrast.toString()).put(key,key.equals("relation")?"patentable":
                    key.equals("quotes")?new JSONArray().put("A & B in a trial.").put("fabricated quotation"):new JSONArray().put("1.1").put("1.1"));
            raw.put("contrasts",new JSONArray().put(invalid));
            try{Reading.verify(raw,payload,null,"");throw new AssertionError();}catch(JSONException expected){}
        }
        raw.remove("contrasts");
        check(Reading.verify(point,payload,compared,"test").getJSONArray("contrasts").length()==1);
        System.out.println("PASS: semantic quote pairs, relation whitelist, wrong source and fabricated text refused");
        for(String bad:new String[]{"[\"1.1\"]","[\"1.1\",\"1.1\"]","[\"1.1\",\"2.9\"]","[\"2.1\",1]"}){
            raw.put("comparison",new JSONObject().put("text","x").put("refs",new JSONArray(bad)));
            try{Reading.verify(raw,payload,null,"");throw new AssertionError();}catch(JSONException expected){}
        }
        JSONObject updated=Reading.verify(point,payload,report,"question A");
        check(report.getJSONArray("turns").length()==0&&Reading.payload("topic",papers,updated,"question B").toString().contains("question A"));
        System.out.println("PASS: evidence IDs, cross-source comparison, whitelisted fields, bounded follow-up context");
    }
}
