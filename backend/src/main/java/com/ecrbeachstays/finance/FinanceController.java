package com.ecrbeachstays.finance;

import com.ecrbeachstays.auth.*;
import com.ecrbeachstays.common.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.*;

@RestController
@RequestMapping("/api/admin")
class FinanceController {
    record Expense(UUID propertyId, @NotNull @Pattern(regexp = "MAINTENANCE|ELECTRICITY|STAFF|CLEANING|SUPPLIES|MARKETING|OTHER") String category,
                   @Min(1) long amount, @NotNull LocalDate spentOn, @NotNull @Size(max = 500) String note) {}

    private final ReportService reports;
    private final ReportExport export;
    private final Access access;
    private final Audit audit;
    private final Db db;

    FinanceController(ReportService reports, ReportExport export, Access access, Audit audit, Db db) {
        this.reports = reports;
        this.export = export;
        this.access = access;
        this.audit = audit;
        this.db = db;
    }

    private ReportService.Filter filter(LocalDate from, LocalDate to, UUID propertyId) {
        return new ReportService.Filter(from, to, propertyId, access.scope(Permission.VIEW_FINANCE));
    }

    @GetMapping("/dashboard")
    Map<String, Object> dashboard(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam(required = false) UUID propertyId,
                                  @RequestParam(defaultValue = "day") String group) {
        return reports.dashboard(filter(from, to, propertyId), group);
    }

    @GetMapping("/reports/cash-flow")
    List<Map<String, Object>> cashFlow(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam(required = false) UUID propertyId) {
        return reports.cashFlow(filter(from, to, propertyId));
    }

    @GetMapping("/reports/performance")
    Map<String, Object> performance(@RequestParam LocalDate from, @RequestParam LocalDate to, @RequestParam(required = false) UUID propertyId) {
        return reports.performance(filter(from, to, propertyId));
    }

    /** /reports/cash-flow.xlsx, /reports/bookings.pdf and so on. */
    @GetMapping("/reports/{type:cash-flow|bookings}.{format:xlsx|pdf}")
    ResponseEntity<byte[]> download(@PathVariable String type, @PathVariable String format, @RequestParam LocalDate from, @RequestParam LocalDate to,
                                    @RequestParam(required = false) UUID propertyId) {
        ReportService.Filter f = filter(from, to, propertyId);
        List<Map<String, Object>> rows = type.equals("bookings") ? reports.bookings(f) : reports.cashFlow(f);
        String title = (type.equals("bookings") ? "Bookings " : "Cash flow ") + from + " to " + to;
        boolean excel = format.equals("xlsx");
        return ResponseEntity.ok()
                .contentType(excel ? MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") : MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + type + "-" + from + "-" + to + "." + format + "\"")
                .body(excel ? export.excel(title, rows) : export.pdf(title, rows));
    }

    @GetMapping("/expenses")
    List<Map<String, Object>> expenses(@RequestParam LocalDate from, @RequestParam LocalDate to) {
        return db.rows("""
                select e.*, p.name as property_name from ecr.expenses e left join ecr.properties p on p.id = e.property_id
                where e.spent_on between :from and :to and""" + Access.scoped("e.property_id") + "order by e.spent_on desc, e.created_at desc",
                "from", from, "to", to, "scope", access.scope(Permission.VIEW_FINANCE));
    }

    @PostMapping("/expenses")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public Map<String, Object> addExpense(@Valid @RequestBody Expense in) {
        Profile me = access.require(Permission.MANAGE_EXPENSES);
        UUID id = db.sql("""
                insert into ecr.expenses (property_id, category, amount, spent_on, note, created_by) values (:p, :c, :a, :d, :n, :by) returning id""",
                "p", in.propertyId(), "c", in.category(), "a", in.amount(), "d", in.spentOn(), "n", in.note(), "by", me.id()).query(UUID.class).single();
        audit.log(me.id(), "CREATE", "expense", id, in.propertyId(), in);
        return Map.of("id", id);
    }

    @DeleteMapping("/expenses/{id}")
    @Transactional
    public void deleteExpense(@PathVariable UUID id) {
        Profile me = access.require(Permission.MANAGE_EXPENSES);
        Map<String, Object> old = db.row("select * from ecr.expenses where id = :id", "id", id).orElseThrow(() -> ApiException.notFound("Expense"));
        db.update("delete from ecr.expenses where id = :id", "id", id);
        audit.log(me.id(), "DELETE", "expense", id, (UUID) old.get("propertyId"), old);
    }
}
