package org.beyondmuon.research;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;

/** Separate app_process test VM. No real sockets, credentials, balances or model calls. */
public final class ResearchAuthTest {
    private static final String TEST_KEY="SyntheticTestCredential";
    private static int response;
    private static String json="{}";
    private static Fixture last;
    private static final class Fixture extends HttpsURLConnection {
        final ByteArrayOutputStream body=new ByteArrayOutputStream();
        String auth;
        Fixture(URL url){super(url);}
        public void connect() {}
        public void disconnect() {}
        public boolean usingProxy(){return false;}
        public String getCipherSuite(){return "fixture";}
        public Certificate[] getLocalCertificates(){return null;}
        public Certificate[] getServerCertificates(){return null;}
        public void setRequestProperty(String name,String value){
            if ("Authorization".equalsIgnoreCase(name)) auth=value;
            super.setRequestProperty(name,value);
        }
        public int getResponseCode(){return response;}
        public OutputStream getOutputStream(){return body;}
        public InputStream getInputStream(){return new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8));}
        public InputStream getErrorStream(){throw new AssertionError("raw provider error read");}
    }
    private static void check(boolean ok,String why){if(!ok)throw new AssertionError(why);}
    private static String rejected(int code) throws Exception {
        response=code;
        try {new ResearchClient().generate("topic",new JSONArray(),TEST_KEY);throw new AssertionError("expected HTTP failure");}
        catch(ResearchClient.Failure e){
            check(("Bearer "+TEST_KEY).equals(last.auth) && "POST".equals(last.getRequestMethod()),"wrong model authorization");
            check(!last.body.toString("UTF-8").contains(TEST_KEY) && !e.getMessage().contains(TEST_KEY),"credential leak");
            return e.getMessage();
        }
    }
    public static void main(String[] args) throws Exception {
        URL.setURLStreamHandlerFactory(scheme->new URLStreamHandler(){
            protected URLConnection openConnection(URL url){
                check("https".equals(url.getProtocol()),"unexpected protocol");return last=new Fixture(url);
            }
        });
        String unauthorized=rejected(401),forbidden=rejected(403);
        check(!unauthorized.equals(forbidden),"401 and 403 are indistinguishable");
        check(unauthorized.contains("401") && forbidden.contains("403") && rejected(402).contains("402"),"missing status");
        check(rejected(429).contains("429") && rejected(503).contains("503"),"other status");
        System.out.println("PASS: simulated report 401/402/403/429/503, safe errors, Bearer header only");
        response=401;
        try {new ResearchClient().search("matrix");throw new AssertionError("expected paper failure");}
        catch(ResearchClient.Failure e){check(last.auth==null && e.getMessage().contains("Crossref"),"paper request mixed with model");}
        System.out.println("PASS: Crossref HTTP error stays separate and unauthenticated");
        response=200;
        for (boolean available:new boolean[]{true,false}) {
            json="{\"is_available\":"+available+",\"balance_infos\":[{\"total_balance\":\"1234\"}]}";
            check(new ResearchClient().checkKey(TEST_KEY)==available,"wrong availability");
            check("GET".equals(last.getRequestMethod()) && last.body.size()==0 && !last.getInstanceFollowRedirects(),"unsafe check method");
            check(last.getURL().toString().equals("https://api.deepseek.com/user/balance"),"wrong check route");
            check(("Bearer "+TEST_KEY).equals(last.auth),"wrong check authorization");
        }
        json="{\"is_available\":\"true\"}";
        try {new ResearchClient().checkKey(TEST_KEY);throw new AssertionError("accepted bad availability");}
        catch(org.json.JSONException expected){}
        for(int code:new int[]{301,401,402,403,429,500}) {
            response=code;
            try {new ResearchClient().checkKey(TEST_KEY);throw new AssertionError("accepted error");}
            catch(ResearchClient.Failure e){check(e.getMessage().contains(""+code) && !e.getMessage().contains(TEST_KEY),"bad check error");}
        }
        System.out.println("PASS: simulated account GET, no body or redirect, strict availability, safe HTTP failures");
    }
}
