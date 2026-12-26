package ma.enset.security.customerservice;

import ma.enset.security.customerservice.entities.Customer;
import ma.enset.security.customerservice.entities.DigitalAccessOperation.Status;
import ma.enset.security.customerservice.repositories.CustomerRepo;
import ma.enset.security.customerservice.repositories.DigitalAccessRepo;
import ma.enset.security.customerservice.service.OnboardingIdentityProvider;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import java.util.UUID;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"eureka.client.enabled=false","spring.datasource.url=jdbc:h2:mem:digitalAccessTest",
    "ebank.demo-data=false","ebank.onboarding.enabled=true"})
@AutoConfigureMockMvc
class DigitalAccessTests {
    @Autowired MockMvc mvc;
    @Autowired CustomerRepo customers;
    @Autowired DigitalAccessRepo operations;
    @Autowired PlatformTransactionManager manager;
    @MockitoBean OnboardingIdentityProvider idp;
    private static final String ISSUER="http://localhost:18089/realms/ebank-realm";
    private static final String PASSWORD="Fictional-Strong-123";
    private String email(String username){return username+"@example.invalid";}
    private String onboarding(UUID id,String user){
        return "{\"requestId\":\""+id+"\",\"name\":\"Test Customer\",\"email\":\""+email(user)+"\",\"username\":\""+user+"\",\"temporaryPassword\":\""+PASSWORD+"\"}";
    }
    private String digital(String user){return "{\"username\":\""+user+"\",\"temporaryPassword\":\""+PASSWORD+"\"}";}
    private static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor role(String name){
        return jwt().authorities(new SimpleGrantedAuthority("ROLE_"+name));
    }
    private Customer legacy(String username){
        return customers.saveAndFlush(Customer.builder().name("Legacy Fixture").email(email(username)).build());
    }
    private void assertCommittedLink(UUID operation,String subject) {
        var isolated=new TransactionTemplate(manager);
        isolated.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        isolated.executeWithoutResult(ts->{
            var op=operations.findById(operation).orElseThrow();
            var record=customers.findById(op.getCustomerId()).orElseThrow();
            assertThat(record.getIdentitySubject()).isEqualTo(subject);
            assertThat(record.getIdentityIssuer()).isEqualTo(ISSUER);
            assertThat(op.getLinkedSubject()).isEqualTo(subject);
        });
    }

    @Test void strictAdminOnlyAndStrictNewPayloads() throws Exception {
        long before=customers.count(), opBefore=operations.count();
        for(String prefix:new String[]{"/customers","/api/customers"}) {
            mvc.perform(get(prefix+"/digital-access")).andExpect(status().isUnauthorized());
            for(String unauthorized:new String[]{"CLIENT","CONSEILLER","OTHER"}) {
                mvc.perform(get(prefix+"/digital-access").with(role(unauthorized))).andExpect(status().isForbidden());
                mvc.perform(post(prefix+"/onboarding").with(role(unauthorized)).contentType("application/json")
                    .content(onboarding(UUID.randomUUID(),"invalid-role"))).andExpect(status().isForbidden());
                mvc.perform(post(prefix+"/1/digital-access").with(role(unauthorized)).contentType("application/json")
                    .content(digital("invalid-role"))).andExpect(status().isForbidden());
            }
            for(String injected:new String[]{"role","identitySubject","identityIssuer","enabled","groups"}) {
                String payload=onboarding(UUID.randomUUID(),"invalid-role");
                payload=payload.substring(0,payload.length()-1)+",\""+injected+"\":\"ADMIN\"}";
                mvc.perform(post(prefix+"/onboarding").with(role("ADMIN")).contentType("application/json")
                    .content(payload)).andExpect(status().isBadRequest());
            }
            mvc.perform(post(prefix+"/1/digital-access").with(role("ADMIN")).contentType("application/json")
                .content("{\"username\":\"bad-user\",\"temporaryPassword\":\"short\",\"role\":\"ADMIN\"}"))
                .andExpect(status().isBadRequest());
            mvc.perform(post(prefix+"/onboarding").with(role("ADMIN")).contentType("application/json")
                .content(onboarding(UUID.randomUUID(),"invalid-role").replace(PASSWORD,"weak"))).andExpect(status().isBadRequest());
        }
        assertThat(customers.count()).isEqualTo(before);
        assertThat(operations.count()).isEqualTo(opBefore);
        verifyNoInteractions(idp);
    }

    @Test void successfulOnboardingCommitsLinkBeforeEnableAndIsIdempotent() throws Exception {
        UUID request=UUID.randomUUID();
        String user="new-success", subject=UUID.randomUUID().toString();
        long before=customers.count();
        when(idp.prepare(any(),eq(user),eq(email(user)),eq("Test Customer"),eq(PASSWORD)))
            .thenAnswer(inv->{
                UUID operation=inv.getArgument(0);
                var op=operations.findById(operation).orElseThrow();
                assertThat(customers.findById(op.getCustomerId()).orElseThrow().getIdentitySubject()).isNull();
                return subject;
            });
        doAnswer(inv->{assertCommittedLink(inv.getArgument(0),subject);return null;})
            .when(idp).enable(any(),eq(subject),eq(user),eq(email(user)));
        for(int i=0;i<2;i++) {
            mvc.perform(post("/api/customers/onboarding").with(role("ADMIN")).contentType("application/json")
                .content(onboarding(request,user))).andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("ACTIVE")).andExpect(jsonPath("$.username").value(user))
                .andExpect(jsonPath("$.identitySubject").doesNotExist()).andExpect(jsonPath("$.temporaryPassword").doesNotExist());
        }
        assertThat(customers.count()).isEqualTo(before+1);
        var op=operations.findByRequestId(request).orElseThrow();
        assertThat(op.getStatus()).isEqualTo(Status.ACTIVE);
        verify(idp,times(1)).prepare(any(),eq(user),eq(email(user)),eq("Test Customer"),eq(PASSWORD));
        verify(idp,times(1)).enable(any(),eq(subject),eq(user),eq(email(user)));
        mvc.perform(get("/api/customers/me").with(jwt().jwt(j->j.claim("iss",ISSUER).subject(subject))
            .authorities(new SimpleGrantedAuthority("ROLE_CLIENT"))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(op.getCustomerId()))
            .andExpect(jsonPath("$.identitySubject").doesNotExist());
        mvc.perform(post("/api/customers/onboarding").with(role("ADMIN")).contentType("application/json")
            .content(onboarding(request,"different-user"))).andExpect(status().isConflict());
        mvc.perform(post("/api/customers/onboarding").with(role("ADMIN")).contentType("application/json")
            .content(onboarding(UUID.randomUUID(),user))).andExpect(status().isConflict());
    }

    @Test void uncertainPrepareRetryUsesDurableOperationAndSameCustomer() throws Exception {
        UUID request=UUID.randomUUID();
        String user="uncertain-prepare", subject=UUID.randomUUID().toString();
        long before=customers.count();
        when(idp.prepare(any(),eq(user),eq(email(user)),eq("Test Customer"),eq(PASSWORD)))
            .thenThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"fictional remote details"))
            .thenReturn(subject);
        mvc.perform(post("/api/customers/onboarding").with(role("ADMIN")).contentType("application/json")
            .content(onboarding(request,user))).andExpect(status().isServiceUnavailable());
        var op=operations.findByRequestId(request).orElseThrow();
        assertThat(op.getStatus()).isEqualTo(Status.FAILED);
        assertThat(customers.findById(op.getCustomerId()).orElseThrow().getIdentitySubject()).isNull();
        mvc.perform(post("/api/customers/onboarding").with(role("ADMIN")).contentType("application/json")
            .content(onboarding(request,user))).andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("ACTIVE"));
        ArgumentCaptor<UUID> marker=ArgumentCaptor.forClass(UUID.class);
        verify(idp,times(2)).prepare(marker.capture(),eq(user),eq(email(user)),eq("Test Customer"),eq(PASSWORD));
        assertThat(marker.getAllValues()).containsExactly(op.getId(),op.getId());
        assertThat(customers.count()).isEqualTo(before+1);
        assertThat(operations.findByRequestId(request).orElseThrow().getCustomerId()).isEqualTo(op.getCustomerId());
    }

    @Test void enableFailureKeepsCommittedLinkAndNeverResetsCredentialOnRetry() throws Exception {
        String user="uncertain-enable", subject=UUID.randomUUID().toString();
        Customer customer=legacy(user);
        when(idp.prepare(any(),eq(user),eq(email(user)),eq("Legacy Fixture"),eq(PASSWORD))).thenReturn(subject);
        doAnswer(inv->{assertCommittedLink(inv.getArgument(0),subject);throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE,"fictional");})
            .doAnswer(inv->{assertCommittedLink(inv.getArgument(0),subject);return null;})
            .when(idp).enable(any(),eq(subject),eq(user),eq(email(user)));
        String path="/customers/"+customer.getId()+"/digital-access";
        mvc.perform(post(path).with(role("ADMIN")).contentType("application/json").content(digital(user)))
            .andExpect(status().isServiceUnavailable());
        assertThat(customers.findById(customer.getId()).orElseThrow().getIdentitySubject()).isEqualTo(subject);
        assertThat(operations.findByCustomerId(customer.getId()).orElseThrow().getStatus()).isEqualTo(Status.FAILED);
        mvc.perform(post(path).with(role("ADMIN")).contentType("application/json").content(digital(user)))
            .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("ACTIVE"));
        verify(idp,times(1)).prepare(any(),eq(user),eq(email(user)),eq("Legacy Fixture"),eq(PASSWORD));
        verify(idp,times(2)).enable(any(),eq(subject),eq(user),eq(email(user)));
    }

    @Test void concurrentSameRequestProducesOnlyOneCustomerAndOneIdentity() throws Exception {
        UUID request=UUID.randomUUID();
        String user="concurrent-fixture", subject=UUID.randomUUID().toString();
        long before=customers.count();
        CountDownLatch preparing=new CountDownLatch(1), release=new CountDownLatch(1);
        when(idp.prepare(any(),eq(user),eq(email(user)),eq("Test Customer"),eq(PASSWORD)))
            .thenAnswer(inv->{preparing.countDown();assertThat(release.await(4,TimeUnit.SECONDS)).isTrue();return subject;});
        try(var executor=Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<Integer> call=()->mvc.perform(post("/api/customers/onboarding").with(role("ADMIN"))
                .contentType("application/json").content(onboarding(request,user))).andReturn().getResponse().getStatus();
            Future<Integer> a=executor.submit(call);
            assertThat(preparing.await(5,TimeUnit.SECONDS)).isTrue();
            Future<Integer> b=executor.submit(call);
            release.countDown();
            assertThat(a.get(8,TimeUnit.SECONDS)).isEqualTo(201);
            assertThat(b.get(8,TimeUnit.SECONDS)).isEqualTo(201);
        } finally {release.countDown();}
        assertThat(customers.count()).isEqualTo(before+1);
        verify(idp,times(1)).prepare(any(),eq(user),eq(email(user)),eq("Test Customer"),eq(PASSWORD));
        verify(idp,times(1)).enable(any(),eq(subject),eq(user),eq(email(user)));
    }

    @Test void linkedLegacyCannotBeAdoptedAndListDoesNotExposeSubject() throws Exception {
        String subject=UUID.randomUUID().toString();
        var linked=customers.saveAndFlush(Customer.builder().name("Legacy Linked").email(email("linked-fixture"))
            .identityIssuer(ISSUER).identitySubject(subject).build());
        var unlinked=legacy("unlinked-fixture");
        mvc.perform(get("/api/customers/digital-access").with(role("ADMIN")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[?(@.customerId == "+linked.getId()+")].status").value(org.hamcrest.Matchers.contains("ACTIVE")))
            .andExpect(jsonPath("$[?(@.customerId == "+unlinked.getId()+")].status").value(org.hamcrest.Matchers.contains("NOT_PROVISIONED")))
            .andExpect(content().string(org.hamcrest.Matchers.not(org.hamcrest.Matchers.containsString(subject))));
        mvc.perform(post("/api/customers/"+linked.getId()+"/digital-access").with(role("ADMIN"))
            .contentType("application/json").content(digital("linked-fixture"))).andExpect(status().isConflict());
        verifyNoInteractions(idp);
    }
}
