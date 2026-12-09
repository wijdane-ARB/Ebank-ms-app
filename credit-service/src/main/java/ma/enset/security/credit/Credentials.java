package ma.enset.security.credit;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.Base64;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

final class Credentials {
    private static final SecureRandom RANDOM=new SecureRandom();
    private Credentials() {}
    static String sha256(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes(value))); }
        catch(NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    static boolean constantEquals(String actual,String expected) {
        return actual!=null && expected!=null && MessageDigest.isEqual(bytes(actual),bytes(expected));
    }
    static String hmac(String secret,String message) {
        try {
            Mac mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(bytes(secret),"HmacSHA256"));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(mac.doFinal(bytes(message)));
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
    static String randomToken() {
        byte[] data=new byte[32]; RANDOM.nextBytes(data);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(data);
    }
    static String code() { return String.format(java.util.Locale.ROOT,"%08d",RANDOM.nextInt(100_000_000)); }
    private static byte[] bytes(String value) { return value.getBytes(StandardCharsets.UTF_8); }
}
