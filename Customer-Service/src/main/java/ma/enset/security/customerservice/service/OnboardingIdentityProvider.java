package ma.enset.security.customerservice.service;

import java.util.UUID;

/** Remote identity operations restricted to the uniquely marked new user. */
public interface OnboardingIdentityProvider {
    String prepare(UUID operation, String username, String email, String name, String temporaryPassword);
    void enable(UUID operation, String subject, String username, String email);
}
