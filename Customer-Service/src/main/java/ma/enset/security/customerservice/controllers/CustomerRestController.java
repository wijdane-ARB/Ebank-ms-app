package ma.enset.security.customerservice.controllers;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import ma.enset.security.customerservice.entities.Customer;
import ma.enset.security.customerservice.service.CustomerService;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.List;

@RestController
@RequestMapping({"/customers", "/api/customers"})
public class CustomerRestController {
    private final CustomerService customers;
    public CustomerRestController(CustomerService customers) { this.customers = customers; }
    @GetMapping public List<Customer> list(@AuthenticationPrincipal Jwt jwt, Authentication auth) {
        return isClient(auth) ? List.of(customers.self(jwt)) : customers.getAllCustomers();
    }
    @GetMapping("/me") public Customer self(@AuthenticationPrincipal Jwt jwt) { return customers.self(jwt); }
    @GetMapping("/{id}") public Customer byId(@PathVariable Long id, @AuthenticationPrincipal Jwt jwt, Authentication auth) {
        if (isClient(auth) && !id.equals(customers.self(jwt).getId())) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Client introuvable");
        }
        return customers.findCustomerById(id);
    }
    @PostMapping @ResponseStatus(HttpStatus.CREATED)
    public Customer create(@Valid @RequestBody NewCustomer customer) {
        return customers.saveCustomer(Customer.builder().name(customer.name()).email(customer.email()).build());
    }
    private boolean isClient(Authentication a) {
        return a.getAuthorities().stream().noneMatch(r -> r.getAuthority().equals("ROLE_ADMIN") || r.getAuthority().equals("ROLE_CONSEILLER"));
    }
    public record NewCustomer(@NotBlank @Size(max=120) String name, @Email @NotBlank @Size(max=254) String email) {}
}
