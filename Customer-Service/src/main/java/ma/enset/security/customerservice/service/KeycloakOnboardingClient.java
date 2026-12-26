package ma.enset.security.customerservice.service;

import org.springframework.stereotype.Component;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;

@Component
public class KeycloakOnboardingClient implements OnboardingIdentityProvider {
    private static final Logger LOG=LoggerFactory.getLogger(KeycloakOnboardingClient.class);
    // A phase contains several verified Keycloak calls. The dedicated gateway
    // onboarding POST routes allow 45 seconds; each independent phase is bounded.
    private static final Duration PHASE_BUDGET=Duration.ofSeconds(15);
    private static final String REALM="ebank-realm";
    private static final String CLIENT_ID="ebank-customer-onboarding";
    private static final Set<String> BANK_ROLES=Set.of("CLIENT","CONSEILLER","ADMIN");
    private static final String MARKER="ebankOnboardingOperation";
    private static final String GROUP="/ebank-onboarding-customers";
    private static final String USERS="/admin/realms/"+REALM+"/users";
    private static final Set<String> ALLOWED_ROLES=Set.of("CLIENT","default-roles-"+REALM,"offline_access","uma_authorization");
    private final ObjectMapper json;
    private final URI base;
    private final String issuer, clientId, secret;
    private final boolean enabled;
    private final ThreadLocal<Long> deadline=new ThreadLocal<>();
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2))
        .followRedirects(HttpClient.Redirect.NEVER).build();

    public KeycloakOnboardingClient(ObjectMapper json,
        @Value("${ebank.onboarding.enabled:false}") boolean enabled,
        @Value("${ebank.onboarding.admin-url:http://keycloak:8080}") String url,
        @Value("${ebank.onboarding.client-id:}") String clientId,
        @Value("${ebank.onboarding.client-secret:}") String secret,
        @Value("${ebank.issuer}") String issuer) {
        this.json=json; this.enabled=enabled; this.clientId=clientId; this.secret=secret; this.issuer=issuer;
        base=URI.create(url);
        if (base.getHost()==null || !Set.of("http","https").contains(base.getScheme()) ||
            base.getUserInfo()!=null || base.getQuery()!=null || base.getFragment()!=null ||
            !(base.getPath().isEmpty() || base.getPath().equals("/")))
            throw new IllegalArgumentException("Invalid onboarding identity provider configuration");
        URI origin=URI.create(issuer);
        if(origin.getHost()==null || !Set.of("http","https").contains(origin.getScheme()) ||
            origin.getUserInfo()!=null || origin.getQuery()!=null || origin.getFragment()!=null ||
            !origin.getPath().endsWith("/realms/"+REALM))
            throw new IllegalArgumentException("Invalid onboarding issuer configuration");
        if(enabled && (!CLIENT_ID.equals(clientId) || secret.isBlank()))
            throw new IllegalArgumentException("Missing dedicated onboarding client configuration");
    }

    @Override public String prepare(UUID operation,String username,String email,String name,String password) {
        deadline.set(System.nanoTime()+PHASE_BUDGET.toNanos());
        try { return prepareWithinDeadline(operation,username,email,name,password); }
        catch(ResponseStatusException error) {
            LOG.warn("Onboarding identity phase prepare failed: status={}",error.getStatusCode().value());
            throw error;
        } finally { deadline.remove(); }
    }
    private String prepareWithinDeadline(UUID operation,String username,String email,String name,String password) {
        String token=token();
        JsonNode user=find(token,username);
        if(user==null) {
            Map<String,Object> document=new LinkedHashMap<>();
            document.put("username",username);
            document.put("email",email);
            String[] names=name.trim().split("[ \t]+",2);
            document.put("firstName",names[0]);
            if(names.length>1) document.put("lastName",names[1]);
            document.put("enabled",false);
            document.put("emailVerified",false);
            document.put("attributes",Map.of(MARKER,List.of(operation.toString())));
            document.put("requiredActions",List.of("UPDATE_PASSWORD"));
            document.put("groups",List.of(GROUP));
            document.put("credentials",List.of(Map.of("type","password","value",password,"temporary",true)));
            var response=request(token,"POST",USERS,document);
            // A conflicting username is recoverable ONLY if it was created by this operation.
            if(response.statusCode()!=201 && response.statusCode()!=409)
                throw unavailable();
            user=find(token,username);
            if(user==null) throw response.statusCode()==409?conflict():unavailable();
        }
        String subject=verify(user,operation,username,email);
        if(user.path("enabled").asBoolean(true) || !hasAction(user,"UPDATE_PASSWORD")) throw conflict();
        verifyClientRoles(token,subject);
        return subject;
    }

    @Override public void enable(UUID operation,String subject,String username,String email) {
        deadline.set(System.nanoTime()+PHASE_BUDGET.toNanos());
        try { enableWithinDeadline(operation,subject,username,email); }
        catch(ResponseStatusException error) {
            LOG.warn("Onboarding identity phase enable failed: status={}",error.getStatusCode().value());
            throw error;
        } finally {deadline.remove();}
    }
    private void enableWithinDeadline(UUID operation,String subject,String username,String email) {
        String token=token();
        String safeSubject=uuid(subject);
        JsonNode user=read(token,USERS+"/"+safeSubject);
        if(!verify(user,operation,username,email).equals(safeSubject)) throw conflict();
        verifyClientRoles(token,safeSubject);
        if(!user.path("enabled").asBoolean(false)) {
            if(!hasAction(user,"UPDATE_PASSWORD")) throw conflict();
            require(request(token,"PUT",USERS+"/"+safeSubject,Map.of("enabled",true)),204);
            user=read(token,USERS+"/"+safeSubject);
            if(!verify(user,operation,username,email).equals(safeSubject) ||
                !user.path("enabled").asBoolean(false)) throw unavailable();
            verifyClientRoles(token,safeSubject);
        }
        // If enable previously succeeded but the DB acknowledgement failed, recovery
        // observes the same enabled identity and never changes its password/actions.
    }

    private void addRoles(JsonNode list,Set<String> roles) {
        if(!list.isArray()) throw unavailable();
        for(JsonNode role:list) {
            String name=role.path("name").asText();
            if(!ALLOWED_ROLES.contains(name)) throw conflict();
            roles.add(name);
        }
    }
    private void verifyClientRoles(String token,String subject) {
        JsonNode groups=read(token,USERS+"/"+subject+"/groups");
        if(!groups.isArray() || groups.size()!=1 || !GROUP.equals(groups.get(0).path("path").asText())) throw conflict();
        String group=uuid(groups.get(0).path("id").asText());
        Set<String> roles=new HashSet<>();
        addRoles(read(token,USERS+"/"+subject+"/role-mappings/realm/composite"),roles);
        addRoles(read(token,"/admin/realms/"+REALM+"/groups/"+group+"/role-mappings/realm/composite"),roles);
        if(!roles.contains("CLIENT")) throw unavailable();
    }
    private JsonNode find(String token,String username) {
        JsonNode list=read(token,USERS+"?username="+encode(username)+"&exact=true&max=2");
        if(!list.isArray()) throw unavailable();
        if(list.size()==0) return null;
        if(list.size()!=1) throw conflict();
        String subject=uuid(list.get(0).path("id").asText());
        JsonNode user=read(token,USERS+"/"+subject);
        if(!subject.equals(user.path("id").asText())) throw conflict();
        return user;
    }
    private String verify(JsonNode user,UUID operation,String username,String email) {
        if(!username.equals(user.path("username").asText()) ||
            !email.equalsIgnoreCase(user.path("email").asText()) ||
            !user.path("enabled").isBoolean()) throw conflict();
        JsonNode marker=user.path("attributes").path(MARKER);
        if(!marker.isArray() || marker.size()!=1 || !operation.toString().equals(marker.get(0).asText())) throw conflict();
        return uuid(user.path("id").asText());
    }
    private boolean hasAction(JsonNode user,String action) {
        for(JsonNode item:user.path("requiredActions")) if(action.equals(item.asText())) return true;
        return false;
    }
    private String token() {
        if(!enabled) throw unavailable();
        String form="grant_type=client_credentials&client_id="+encode(clientId)+"&client_secret="+encode(secret);
        var response=send(HttpRequest.newBuilder(base.resolve("/realms/"+REALM+"/protocol/openid-connect/token"))
            .timeout(remaining()).header("Content-Type","application/x-www-form-urlencoded")
            .POST(HttpRequest.BodyPublishers.ofString(form)).build(),"service-token");
        require(response,200);
        try {
            String token=json.readTree(response.body()).path("access_token").asText();
            String[] parts=token.split("[.]");
            if(parts.length!=3) throw unavailable();
            JsonNode claims=json.readTree(Base64.getUrlDecoder().decode(parts[1]));
            // Response came directly from the configured, trusted token endpoint;
            // refuse an accidental realm/issuer/client mismatch before using it.
            if(!issuer.equals(claims.path("iss").asText()) || !clientId.equals(claims.path("azp").asText()))
                throw unavailable();
            String adminAudience=issuer.substring(0,issuer.length()-("/realms/"+REALM).length())+"/admin/realms/"+REALM;
            JsonNode audience=claims.path("aud");
            Set<String> audiences=new HashSet<>();
            if(audience.isString()) audiences.add(audience.asText());
            else if(audience.isArray()) {
                for(JsonNode item:audience) {
                    if(!item.isString()) throw unavailable();
                    audiences.add(item.asText());
                }
            }
            if(!audiences.contains(adminAudience) || audiences.contains("ebank-api")) throw unavailable();
            if(!Arrays.asList(claims.path("scope").asText().split(" +")).contains("kc-admin-api")) throw unavailable();
            JsonNode management=claims.path("resource_access").path("realm-management").path("roles");
            if(!management.isArray() || management.size()!=1 || !"query-users".equals(management.get(0).asText()))
                throw unavailable();
            JsonNode realmRoles=claims.path("realm_access").path("roles");
            if(!realmRoles.isMissingNode() && !realmRoles.isArray()) throw unavailable();
            for(JsonNode role:realmRoles) if(!role.isString() || BANK_ROLES.contains(role.asText())) throw unavailable();
            return token;
        } catch(RuntimeException e) { throw unavailable(); }
    }
    private JsonNode read(String token,String path) {
        var response=request(token,"GET",path,null);
        require(response,200);
        try {return json.readTree(response.body());}
        catch(RuntimeException e){throw unavailable();}
    }
    private HttpResponse<String> request(String token,String method,String path,Object body) {
        try {
            var builder=HttpRequest.newBuilder(base.resolve(path)).timeout(remaining())
                .header("Authorization","Bearer "+token).header("Accept","application/json");
            if(body!=null) builder.header("Content-Type","application/json");
            return send(builder.method(method,body==null?HttpRequest.BodyPublishers.noBody():
                HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(),callClass(method,path));
        } catch(ResponseStatusException e) {throw e;}
          catch(RuntimeException e) {throw unavailable();}
    }
    private Duration remaining() {
        Long end=deadline.get();
        if(end==null) throw unavailable();
        long nanos=end-System.nanoTime();
        if(nanos<=0) {
            LOG.warn("Onboarding identity phase deadline exhausted");
            throw unavailable();
        }
        return Duration.ofNanos(nanos);
    }
    private static String callClass(String method,String path) {
        // Never log the URI: searches contain usernames and user paths contain IDs.
        if(method.equals("POST")) return "create-disabled";
        if(method.equals("PUT")) return "enable-verified";
        if(path.startsWith(USERS+"?")) return "exact-user-lookup";
        if(path.endsWith("/role-mappings/realm/composite")) return "effective-realm-roles";
        if(path.endsWith("/groups")) return "onboarding-group-membership";
        return "verify-user";
    }
    private HttpResponse<String> send(HttpRequest req,String stage) {
        try {
            var response=http.send(req,HttpResponse.BodyHandlers.ofString());
            if(response.statusCode()>=300)
                LOG.warn("Onboarding identity call {} returned status={}",stage,response.statusCode());
            return response;
        } catch(InterruptedException e) {
            Thread.currentThread().interrupt();
            LOG.warn("Onboarding identity call {} interrupted",stage);
            throw unavailable();
        } catch(HttpTimeoutException e) {
            LOG.warn("Onboarding identity call {} timed out",stage);
            throw unavailable();
        } catch(Exception e) {
            LOG.warn("Onboarding identity call {} transport failure",stage);
            throw unavailable();
        }
    }
    private static void require(HttpResponse<String> response,int status) {
        if(response.statusCode()!=status) throw unavailable();
    }
    private static String uuid(String value) {
        try {if(UUID.fromString(value).toString().equals(value)) return value;}
        catch(IllegalArgumentException ignored) {}
        throw conflict();
    }
    private static String encode(String text) {return URLEncoder.encode(text,StandardCharsets.UTF_8);}
    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"Service d'accès numérique indisponible");
    }
    private static ResponseStatusException conflict() {
        return new ResponseStatusException(HttpStatus.CONFLICT,"Identité numérique non vérifiée ou déjà utilisée");
    }
}
