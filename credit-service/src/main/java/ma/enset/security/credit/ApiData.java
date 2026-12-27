package ma.enset.security.credit;

import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Page;

final class ApiData {
    private ApiData() {}
    record CreditInput(@NotNull @DecimalMin("0.01") @Digits(integer=12,fraction=2) BigDecimal amount,
                       @Min(1) @Max(600) int durationMonths) {}
    record DecisionInput(@NotNull CreditStatus status,@NotBlank @Size(max=1000) String reason) {}
    record CodeInput(@NotNull @Pattern(regexp="[0-9]{8}") String code) {}
    record RedeemInput(@NotBlank @Size(max=96) String token,@Positive long telegramUserId) {}
    record GrantInput(@Positive long telegramUserId,
                      @NotNull @DecimalMin("0.01") @Digits(integer=12,fraction=2) BigDecimal amount,
                      @Min(1) @Max(600) int durationMonths,
                      @NotBlank @Pattern(regexp="[0-9A-Za-z_-]{12,96}") String intentId) {}
    record SubmitGrant(@NotBlank @Size(max=96) String grant) {}
    record AiBinding(String status,String bindingId) {}
    record AiGrantInput(@Positive long telegramUserId,
                        @NotNull @DecimalMin("0.01") @Digits(integer=12,fraction=2) BigDecimal amount,
                        @Min(1) @Max(600) int durationMonths,
                        @NotBlank @Pattern(regexp="[0-9A-Za-z_-]{12,96}") String intentId,
                        @NotBlank @Pattern(regexp="[0-9a-fA-F-]{36}") String bindingId) {
        GrantInput grantInput() { return new GrantInput(telegramUserId,amount,durationMonths,intentId); }
    }

    record CreditView(Long id,String reference,Long customerId,BigDecimal amount,int durationMonths,
                      CreditStatus status,SubmissionChannel channel,Instant submittedAt,Instant decidedAt,
                      String decisionReason,String advisorId) {
        static CreditView of(CreditRequest x) {
            return new CreditView(x.id,x.reference,x.customerId,x.amount,x.durationMonths,x.status,x.channel,
                                  x.submittedAt,x.decidedAt,x.decisionReason,x.advisorId);
        }
    }
    record Stats(long pending,long accepted,long rejected,Double averageProcessingSeconds) {}
    record CreditPage(List<CreditView> items,long totalElements,int page,int size,int totalPages) {
        static CreditPage of(Page<CreditRequest> page) {
            return new CreditPage(page.getContent().stream().map(CreditView::of).toList(),page.getTotalElements(),
                page.getNumber(),page.getSize(),page.getTotalPages());
        }
    }
    record StatusCounts(long pending,long accepted,long rejected) {}
    record ChannelCounts(long angular,long telegram) {}
    record CustomerOverview(StatusCounts counts,List<CreditView> recent) {}
    record AdvisorDashboard(Stats stats,ChannelCounts channels,CreditPage records) {}
    record LinkIssued(String deepLink,Instant expiresAt) {}
    record LinkInfo(String status,Long telegramUserId,Instant expiresAt) {}
    record Redeemed(String code,Instant expiresAt) {}
    record GrantIssued(String grant) {}
}
