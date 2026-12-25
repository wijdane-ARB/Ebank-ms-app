package ma.enset.security.ebankservice.services;

import ma.enset.security.ebankservice.entities.BankAccount;
import ma.enset.security.ebankservice.repositories.BankAccRepo;
import org.springframework.stereotype.Service;
import java.util.*;

@Service
public class EbankService {
    private final BankAccRepo repo;
    public EbankService(BankAccRepo repo) { this.repo = repo; }
    public List<BankAccount> getAllBankAccounts() { return repo.findAll(); }
    public List<BankAccount> getBankAccountsByCustomerId(Long id) { return repo.findByCustomerId(id); }
    public BankAccount save(BankAccount account) {
        account.setId(UUID.randomUUID().toString());
        account.setCreatedAt(new Date());
        return repo.save(account);
    }
    public void seed(BankAccount account) {
        if (!repo.existsById(account.getId())) repo.save(account);
    }
}
