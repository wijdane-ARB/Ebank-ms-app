package ma.enset.security.customerservice;

import ma.enset.security.customerservice.service.KeycloakOnboardingClient;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import com.sun.net.httpserver.HttpExchange;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;

class KeycloakOnboardingClientTests {
    private static final String ISSUER="https://fixture.example.invalid/realms/ebank-realm";
    private static final String CLIENT="ebank-customer-onboarding";
    private static final String ADMIN_AUD="https://fixture.example.invalid/admin/realms/ebank-realm";
    private static final String EMAIL="fixture@example.invalid";
    private static final String USER="fixture-user";
    private static final String PASS="Fictional-Strong-123";
    private static final String USERS="/admin/realms/ebank-realm/users";
    private static final String GROUP="6e531724-6cc6-4ec0-a8a0-c61c162d8efb";
    private static final String SUBJECT="912cd652-b639-46c7-bea1-0e678e905cee";
    private static final ObjectMapper JSON=new ObjectMapper();

    private static class Provider implements AutoCloseable {
        final HttpServer server;
        final AtomicInteger creates=new AtomicInteger(),enables=new AtomicInteger(),unexpected=new AtomicInteger();
        volatile UUID marker;
        volatile boolean enabled,exists,createConflict,extraRole;
        volatile String issuer=ISSUER;
        volatile Object audience=List.of(ADMIN_AUD);
        volatile String scope="kc-admin-api";
        volatile List<String> management=List.of("query-users"), realmRoles=List.of();
        volatile JsonNode creation;
        Provider() throws Exception {
            server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
            server.createContext("/",this::handle);server.start();
        }
        KeycloakOnboardingClient client(){
            return new KeycloakOnboardingClient(JSON,true,"http://127.0.0.1:"+server.getAddress().getPort(),CLIENT,"fixture-secret",ISSUER);
        }
        void handle(HttpExchange e) {
            try {
                String path=e.getRequestURI().getPath(),method=e.getRequestMethod();
                if(path.equals("/realms/ebank-realm/protocol/openid-connect/token") && method.equals("POST")) {
                    String payload=Base64.getUrlEncoder().withoutPadding().encodeToString(JSON.writeValueAsBytes(Map.of("iss",issuer,"azp",CLIENT,"aud",audience,"scope",scope,
                        "resource_access",Map.of("realm-management",Map.of("roles",management)),
                        "realm_access",Map.of("roles",realmRoles))));
                    respond(e,200,Map.of("access_token","fixture."+payload+".fictional"));return;
                }
                if(!e.getRequestHeaders().getFirst("Authorization").startsWith("Bearer fixture.")){respond(e,401,null);return;}
                if(path.equals(USERS) && method.equals("GET")) {
                    assertThat(e.getRequestURI().getQuery()).contains("username="+USER,"exact=true");
                    respond(e,200,exists?List.of(Map.of("id",SUBJECT)):List.of());return;
                }
                if(path.equals(USERS) && method.equals("POST")) {
                    creates.incrementAndGet();creation=JSON.readTree(e.getRequestBody());
                    marker=UUID.fromString(creation.path("attributes").path("ebankOnboardingOperation").get(0).asText());
                    exists=true;enabled=false;
                    respond(e,createConflict?409:201,null);return;
                }
                if(path.equals(USERS+"/"+SUBJECT) && method.equals("GET")) {
                    respond(e,200,Map.of("id",SUBJECT,"username",USER,"email",EMAIL,"enabled",enabled,
                        "attributes",Map.of("ebankOnboardingOperation",List.of(marker.toString())),
                        "requiredActions",enabled?List.of():List.of("UPDATE_PASSWORD")));return;
                }
                if(path.equals(USERS+"/"+SUBJECT) && method.equals("PUT")) {
                    JsonNode body=JSON.readTree(e.getRequestBody());
                    assertThat(body.size()).isEqualTo(1);assertThat(body.path("enabled").asBoolean()).isTrue();
                    enabled=true;enables.incrementAndGet();respond(e,204,null);return;
                }
                if(path.equals(USERS+"/"+SUBJECT+"/groups") && method.equals("GET")) {
                    respond(e,200,List.of(Map.of("id",GROUP,"path","/ebank-onboarding-customers")));return;
                }
                if(path.equals(USERS+"/"+SUBJECT+"/role-mappings/realm/composite") && method.equals("GET")) {
                    respond(e,200,List.of(Map.of("name",extraRole?"ADMIN":"default-roles-ebank-realm")));return;
                }
                if(path.equals("/admin/realms/ebank-realm/groups/"+GROUP+"/role-mappings/realm/composite") && method.equals("GET")) {
                    respond(e,200,List.of(Map.of("name","CLIENT")));return;
                }
                unexpected.incrementAndGet();respond(e,404,null);
            } catch(Throwable problem) {
                unexpected.incrementAndGet();
                try{respond(e,500,null);}catch(Exception ignored){}
            } finally{e.close();}
        }
        void respond(HttpExchange e,int code,Object body)throws Exception {
            if(body==null){e.sendResponseHeaders(code,-1);return;}
            byte[] bytes=JSON.writeValueAsBytes(body);
            e.getResponseHeaders().set("Content-Type","application/json");
            e.sendResponseHeaders(code,bytes.length);e.getResponseBody().write(bytes);
        }
        public void close(){server.stop(0);}
    }

    @Test void createsDisabledFixedGroupWithTemporaryPasswordAndReconcilesEnable() throws Exception {
        try(Provider p=new Provider()){
            var client=p.client(); UUID marker=UUID.randomUUID();
            assertThat(client.prepare(marker,USER,EMAIL,"Test Fixture",PASS)).isEqualTo(SUBJECT);
            assertThat(p.enabled).isFalse();
            assertThat(p.creation.path("groups").get(0).asText()).isEqualTo("/ebank-onboarding-customers");
            assertThat(p.creation.path("credentials").get(0).path("temporary").asBoolean()).isTrue();
            assertThat(p.creation.path("requiredActions").get(0).asText()).isEqualTo("UPDATE_PASSWORD");
            assertThat(p.creation.path("firstName").asText()).isEqualTo("Test");
            assertThat(p.creation.path("lastName").asText()).isEqualTo("Fixture");
            assertThat(p.creation.path("realmRoles").isMissingNode()).isTrue();
            assertThat(client.prepare(marker,USER,EMAIL,"Test Fixture","Different-Fictional-456")).isEqualTo(SUBJECT);
            client.enable(marker,SUBJECT,USER,EMAIL);
            client.enable(marker,SUBJECT,USER,EMAIL);
            assertThat(p.creates.get()).isEqualTo(1);
            assertThat(p.enables.get()).isEqualTo(1);
            assertThat(p.unexpected.get()).isZero();
        }
    }
    @Test void uncertainCreateConflictRecoversOnlyExactServerMarker() throws Exception {
        try(Provider p=new Provider()){
            UUID operation=UUID.randomUUID();p.createConflict=true;
            assertThat(p.client().prepare(operation,USER,EMAIL,"Test Fixture",PASS)).isEqualTo(SUBJECT);
            assertThatThrownBy(()->p.client().prepare(UUID.randomUUID(),USER,EMAIL,"Test Fixture",PASS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("409");
            assertThat(p.creates.get()).isEqualTo(1);
            assertThat(p.enables.get()).isZero();
        }
    }
    @Test void refusesCredentialScopeDriftBeforeAnyAdminApiMutation() throws Exception {
        try(Provider p=new Provider()){
            p.audience=List.of(ADMIN_AUD,"ebank-api");
            assertThatThrownBy(()->p.client().prepare(UUID.randomUUID(),USER,EMAIL,"Test Fixture",PASS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
            p.audience=List.of("wrong-audience");
            assertThatThrownBy(()->p.client().prepare(UUID.randomUUID(),USER,EMAIL,"Test Fixture",PASS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
            p.audience=ADMIN_AUD;p.management=List.of("query-users","manage-users");
            assertThatThrownBy(()->p.client().prepare(UUID.randomUUID(),USER,EMAIL,"Test Fixture",PASS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
            p.management=List.of("query-users");p.scope="profile";
            assertThatThrownBy(()->p.client().prepare(UUID.randomUUID(),USER,EMAIL,"Test Fixture",PASS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
            p.scope="kc-admin-api";p.realmRoles=List.of("ADMIN");
            assertThatThrownBy(()->p.client().prepare(UUID.randomUUID(),USER,EMAIL,"Test Fixture",PASS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
            assertThat(p.creates.get()).isZero();
            assertThatThrownBy(()->new KeycloakOnboardingClient(JSON,true,"http://127.0.0.1:8080","wrong-client","fixture-secret",ISSUER))
                .isInstanceOf(IllegalArgumentException.class);
        }
    }
    @Test void wrongIssuerAndUnexpectedRoleCannotEnable() throws Exception {
        try(Provider p=new Provider()){
            p.issuer="https://wrong.example.invalid/realms/ebank-realm";
            assertThatThrownBy(()->p.client().prepare(UUID.randomUUID(),USER,EMAIL,"Test Fixture",PASS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("503");
            assertThat(p.creates.get()).isZero();
            p.issuer=ISSUER;p.extraRole=true;
            UUID operation=UUID.randomUUID();
            assertThatThrownBy(()->p.client().prepare(operation,USER,EMAIL,"Test Fixture",PASS))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("409");
            assertThatThrownBy(()->p.client().enable(operation,SUBJECT,USER,EMAIL))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("409");
            assertThat(p.enables.get()).isZero();
        }
    }
}
