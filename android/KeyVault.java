package org.beyondmuon.research;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputFilter;
import android.text.InputType;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.Toast;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class KeyVault {
    private static final String ALIAS = "beyondmuon.deepseek.1";
    private final SharedPreferences prefs;
    private String session;
    KeyVault(Context context) {
        prefs = context.getSharedPreferences("model_private",Context.MODE_PRIVATE);
    }
    String status() { return session != null ? "session" : prefs.contains("sealed") ? "saved" : "none"; }

    private static KeyStore store() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        return ks;
    }
    private static SecretKey key(boolean create) throws Exception {
        KeyStore ks = store();
        if (ks.containsAlias(ALIAS)) return (SecretKey)ks.getKey(ALIAS,null);
        if (!create) throw new java.security.KeyStoreException();
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setKeySize(256)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    String read() throws Exception {
        if (session != null) return session;
        byte[] sealed=Base64.decode(prefs.getString("sealed",""),Base64.NO_WRAP);
        if (sealed.length<29) throw new java.security.KeyStoreException();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key(false),new GCMParameterSpec(128,sealed,0,12));
        byte[] plain=cipher.doFinal(sealed,12,sealed.length-12);
        try { return new String(plain,StandardCharsets.UTF_8); }
        finally { Arrays.fill(plain,(byte)0); }
    }
    private void save(String value,boolean persist) throws Exception {
        if (!persist) { clear(); session=value; return; }
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key(true));
        byte[] iv=cipher.getIV();
        if (iv.length!=12) throw new java.security.KeyStoreException();
        byte[] data=cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] sealed=Arrays.copyOf(iv,iv.length+data.length);
        System.arraycopy(data,0,sealed,iv.length,data.length);
        if (!prefs.edit().putString("sealed",Base64.encodeToString(sealed,Base64.NO_WRAP)).commit()) throw new java.io.IOException();
        session=null;
    }
    private void clear() throws Exception {
        session=null;
        KeyStore ks=store();
        if (ks.containsAlias(ALIAS)) ks.deleteEntry(ALIAS);
        if (!prefs.edit().clear().commit()) throw new java.io.IOException();
    }

    AlertDialog configure(Activity a,Runnable done) {
        boolean dark=!a.getResources().getBoolean(R.bool.light);
        AlertDialog.Builder builder=new AlertDialog.Builder(a,dark ? android.R.style.Theme_Material_Dialog_Alert : android.R.style.Theme_Material_Light_Dialog_Alert);
        Context themed=builder.getContext();
        LinearLayout panel=new LinearLayout(themed);
        panel.setOrientation(LinearLayout.VERTICAL);
        int pad=(int)(a.getResources().getDisplayMetrics().density*20);
        panel.setPadding(pad,pad/2,pad,0);
        EditText input=new EditText(themed);
        input.setHint("完整的 DeepSeek API Key");
        input.setSingleLine();
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        input.setImeOptions(EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        input.setSaveEnabled(false);
        // Keep one extra character so an oversized paste cannot pass as a valid 256-char key.
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(257)});
        panel.addView(input);
        CheckBox remember=new CheckBox(themed);
        remember.setText("在本机加密保存");
        remember.setChecked(!"session".equals(status()));
        panel.addView(remember);
        builder.setTitle("DeepSeek 密钥").setMessage("仅限 DeepSeek 开放平台的 API Key，不是登录密码或第三方平台密钥。取消勾选并保存会移除旧密钥。")
                .setView(panel).setPositiveButton("保存",null).setNegativeButton("取消",null);
        if (!"none".equals(status())) builder.setNeutralButton("删除密钥",null);
        AlertDialog dialog=builder.create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.setOnDismissListener(d->{input.getText().clear();done.run();});
        dialog.setOnShowListener(d->{
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
                String raw=input.getText().toString();
                String value=raw.trim().replaceFirst("(?i)^Bearer\\s+","");
                if (raw.length()>256 || !value.matches("[A-Za-z0-9._-]{12,256}") || value.contains("...")) {
                    input.setError("请粘贴完整密钥，不要使用省略号、星号或引号"); return;
                }
                try {
                    save(value,remember.isChecked());
                    Toast.makeText(a,remember.isChecked()?"已在本机加密保存":"仅本次使用",Toast.LENGTH_SHORT).show();
                    dialog.dismiss();
                } catch (Exception ex) { input.setError("无法保存，请检查系统密钥库。未明文保存。"); }
            });
            if (!"none".equals(status())) dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v->{
                try { clear(); Toast.makeText(a,"已删除密钥",Toast.LENGTH_SHORT).show();dialog.dismiss(); }
                catch (Exception ex) { input.setError("删除失败，请重试。"); }
            });
        });
        dialog.show();
        return dialog;
    }
}
