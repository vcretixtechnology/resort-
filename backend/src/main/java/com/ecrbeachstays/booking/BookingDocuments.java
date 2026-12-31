package com.ecrbeachstays.booking;

import com.ecrbeachstays.common.Db;
import com.google.zxing.*;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import org.openpdf.text.*;
import org.openpdf.text.Font;
import org.openpdf.text.pdf.*;
import org.springframework.http.*;
import org.springframework.stereotype.Component;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.*;
import java.text.NumberFormat;
import java.util.*;
import java.util.List;

/** Booking voucher (with a QR code for check-in) and invoice, as PDF. */
@Component
class BookingDocuments {
    private static final Font TITLE = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 20, new Color(15, 118, 110));
    private static final Font BOLD = FontFactory.getFont(FontFactory.HELVETICA_BOLD, 10);
    private static final Font TEXT = FontFactory.getFont(FontFactory.HELVETICA, 10);

    private final BookingViews views;
    private final Db db;

    BookingDocuments(BookingViews views, Db db) {
        this.views = views;
        this.db = db;
    }

    ResponseEntity<byte[]> response(UUID id, boolean voucher) {
        Map<String, Object> b = views.full(id);
        String name = (voucher ? "voucher-" : "invoice-") + b.get("reference") + ".pdf";
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF)
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + name + "\"").body(render(b, voucher));
    }

    private byte[] render(Map<String, Object> b, boolean voucher) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document pdf = new Document(PageSize.A4, 48, 48, 48, 48);
        PdfWriter.getInstance(pdf, out);
        pdf.open();
        // Optional site content "business": {"name", "address", "gstin", "phone"}
        Map<?, ?> business = db.row("select value from ecr.site_content where key = 'business'")
                .map(r -> r.get("value") instanceof Map<?, ?> m ? m : Map.of()).orElse(Map.of());
        pdf.add(new Paragraph(text(business.get("name"), "ECR Beach Stays"), TITLE));
        for (String key : List.of("address", "phone", "gstin")) {
            if (business.get(key) != null) pdf.add(new Paragraph((key.equals("gstin") ? "GSTIN: " : "") + business.get(key), TEXT));
        }
        pdf.add(new Paragraph((voucher ? "Booking voucher " : "Invoice ") + b.get("reference"), BOLD));
        pdf.add(new Paragraph(" "));

        PdfPTable facts = table(1, 2);
        row(facts, "Guest", b.get("guestName"));
        row(facts, "Property", b.get("propertyName"));
        row(facts, "Rooms", "WHOLE".equals(b.get("mode")) ? "Entire property" : String.join(", ", strings(b.get("roomNames"))));
        if ("DAY".equals(b.get("mode"))) row(facts, "Day visit", b.get("checkIn") + ", " + b.get("dayFrom") + " to " + b.get("dayUntil"));
        else {
            row(facts, "Check-in", b.get("checkIn") + ", from " + b.get("checkInTime"));
            row(facts, "Check-out", b.get("checkOut") + ", by " + b.get("checkOutTime"));
        }
        row(facts, "Guests", b.get("adults") + " adult(s), " + b.get("children") + " child(ren)");
        row(facts, "Status", b.get("status"));
        pdf.add(facts);
        pdf.add(new Paragraph(" "));

        PdfPTable money = table(3, 1);
        if (!voucher && b.get("priceBreakdown") instanceof Map<?, ?> quote && quote.get("lines") instanceof List<?> lines) {
            for (Object line : lines) {
                if (line instanceof Map<?, ?> l) row(money, String.valueOf(l.get("label")), rupees(l.get("amount")));
            }
        }
        row(money, "Total", rupees(b.get("total")));
        row(money, "Paid", rupees(b.get("paid")));
        if (((Number) b.get("refunded")).longValue() > 0) row(money, "Refunded", rupees(b.get("refunded")));
        row(money, "Balance due", rupees(b.get("balance")));
        pdf.add(money);

        if (voucher) {
            pdf.add(new Paragraph(" "));
            Image qr = qrCode(b.get("voucherToken").toString());
            qr.scaleAbsolute(130, 130);
            pdf.add(qr);
            pdf.add(new Paragraph("Show this code at check-in.", TEXT));
        }
        pdf.close();
        return out.toByteArray();
    }

    private static Image qrCode(String text) {
        try {
            BitMatrix bits = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 260, 260);
            BufferedImage image = new BufferedImage(260, 260, BufferedImage.TYPE_BYTE_BINARY);
            for (int x = 0; x < 260; x++) for (int y = 0; y < 260; y++) image.setRGB(x, y, bits.get(x, y) ? 0xFF000000 : 0xFFFFFFFF);
            return Image.getInstance(image, null);
        } catch (WriterException e) {
            throw new IllegalStateException(e);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static PdfPTable table(float... widths) {
        PdfPTable t = new PdfPTable(widths);
        t.setWidthPercentage(100);
        return t;
    }

    private static void row(PdfPTable t, String label, Object value) {
        for (Phrase p : List.of(new Phrase(label, BOLD), new Phrase(String.valueOf(value), TEXT))) {
            PdfPCell cell = new PdfPCell(p);
            cell.setBorder(Rectangle.BOTTOM);
            cell.setBorderColor(Color.LIGHT_GRAY);
            cell.setPadding(6);
            t.addCell(cell);
        }
    }

    private static List<String> strings(Object v) {
        return v instanceof List<?> l ? l.stream().map(String::valueOf).toList() : List.of();
    }

    private static String text(Object v, String fallback) {
        return v == null ? fallback : v.toString();
    }

    /** The built-in PDF fonts have no rupee sign. */
    private static String rupees(Object paise) {
        NumberFormat f = NumberFormat.getInstance(Locale.of("en", "IN"));
        f.setMinimumFractionDigits(2);
        return "INR " + f.format(((Number) paise).longValue() / 100.0);
    }
}
