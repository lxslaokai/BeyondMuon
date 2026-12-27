package org.beyondmuon.research;

import android.content.Context;
import android.graphics.pdf.PdfRenderer;
import android.graphics.pdf.content.PdfPageTextContent;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Only content grants returned by the Android document picker are accepted. */
final class StudyFiles {
    static void write(Context context,Uri uri,String markdown)throws Exception{
        try(OutputStream stream=context.getContentResolver().openOutputStream(uri,"wt")){
            stream.write(markdown.getBytes(StandardCharsets.UTF_8));
        }
    }
    static JSONObject read(Context context,Uri uri,int number)throws Exception{
        File cache=File.createTempFile("study-",".pdf",context.getCacheDir());
        try{
            try(InputStream in=context.getContentResolver().openInputStream(uri);FileOutputStream out=new FileOutputStream(cache)){
                int total=0;byte[] buffer=new byte[8192];
                for(int n;(n=in.read(buffer))!=-1;){
                    total+=n;
                    if(total>12*1024*1024)throw new ResearchClient.Failure("PDF 超过 12 MB，请拆分或改用手动摘录。");
                    out.write(buffer,0,n);
                }
            }
            try(ParcelFileDescriptor fd=ParcelFileDescriptor.open(cache,ParcelFileDescriptor.MODE_READ_ONLY);
                PdfRenderer pdf=new PdfRenderer(fd)){
                JSONArray parts=new JSONArray();
                int samples=Math.min(8,pdf.getPageCount());
                for(int j=0;j<samples;j++){
                    int i=(int)Math.round(j*(pdf.getPageCount()-1.0)/Math.max(1,samples-1));
                    try(PdfRenderer.Page page=pdf.openPage(i)){
                        StringBuilder chunk=new StringBuilder();
                        for(PdfPageTextContent block:page.getTextContents()){
                            chunk.append(block.getText()).append(' ');
                            if(chunk.length()>4000)break;
                        }
                        String text=Reading.trim(chunk.toString(),800);
                        if(text.length()>=12)parts.put(Reading.piece("第 "+(i+1)+" 页",text));
                    }
                }
                if(parts.length()==0)throw new ResearchClient.Failure("抽取页没有可用文字。扫描件请先做 OCR 或手动摘录。");
                String title="本机 PDF "+number+" · "+Reading.trim(parts.getJSONObject(0).getString("text"),58);
                return new JSONObject().put("title",title).put("kind","pdf").put("year","").put("venue","跨页摘录 "+parts.length()+" / "+pdf.getPageCount()+" 页")
                        .put("pages",pdf.getPageCount()).put("parts",parts);
            }
        }finally{cache.delete();}
    }
}
