package com.ecrbeachstays.finance;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.openpdf.text.*;
import org.openpdf.text.pdf.*;
import org.springframework.stereotype.Component;

import java.awt.Color;
import java.io.*;
import java.util.*;
import java.util.List;

/** Turns report rows into Excel or PDF. Amounts arrive in paise and are shown in rupees. */
@Component
class ReportExport {
    private static List<String> columns(List<Map<String, Object>> rows) {
        return rows.isEmpty() ? List.of() : rows.getFirst().keySet().stream().filter(k -> !k.endsWith("Id")).toList();
    }

    /** checkIn -> Check in */
    private static String heading(String key) {
        String s = key.replaceAll("([A-Z])", " $1").toLowerCase(Locale.ROOT);
        return Character.toUpperCase(s.charAt(0)) + s.substring(1);
    }

    byte[] excel(String title, List<Map<String, Object>> rows) {
        try (Workbook book = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = book.createSheet("Report");
            CellStyle bold = book.createCellStyle();
            org.apache.poi.ss.usermodel.Font font = book.createFont();
            font.setBold(true);
            bold.setFont(font);
            CellStyle money = book.createCellStyle();
            money.setDataFormat(book.createDataFormat().getFormat("#,##0.00"));
            Cell top = sheet.createRow(0).createCell(0);
            top.setCellValue(title + " (amounts in INR)");
            top.setCellStyle(bold);
            List<String> columns = columns(rows);
            org.apache.poi.ss.usermodel.Row head = sheet.createRow(2);
            for (int c = 0; c < columns.size(); c++) {
                Cell cell = head.createCell(c);
                cell.setCellValue(heading(columns.get(c)));
                cell.setCellStyle(bold);
                sheet.setColumnWidth(c, 18 * 256);
            }
            for (int r = 0; r < rows.size(); r++) {
                org.apache.poi.ss.usermodel.Row line = sheet.createRow(r + 3);
                for (int c = 0; c < columns.size(); c++) {
                    Object v = rows.get(r).get(columns.get(c));
                    Cell cell = line.createCell(c);
                    if (v instanceof Long paise) {
                        cell.setCellValue(paise / 100.0);
                        cell.setCellStyle(money);
                    } else {
                        cell.setCellValue(v == null ? "" : v.toString());
                    }
                }
            }
            book.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    byte[] pdf(String title, List<Map<String, Object>> rows) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Document pdf = new Document(PageSize.A4.rotate(), 28, 28, 28, 28);
        PdfWriter.getInstance(pdf, out);
        pdf.open();
        pdf.add(new Paragraph(title + " (amounts in INR)", FontFactory.getFont(FontFactory.HELVETICA_BOLD, 14)));
        pdf.add(new Paragraph(" "));
        List<String> columns = columns(rows);
        if (columns.isEmpty()) {
            pdf.add(new Paragraph("Nothing in this period."));
        } else {
            PdfPTable table = new PdfPTable(columns.size());
            table.setWidthPercentage(100);
            table.setHeaderRows(1);
            for (String c : columns) {
                PdfPCell cell = new PdfPCell(new Phrase(heading(c), FontFactory.getFont(FontFactory.HELVETICA_BOLD, 8)));
                cell.setBackgroundColor(new Color(226, 240, 238));
                table.addCell(cell);
            }
            for (Map<String, Object> row : rows) {
                for (String c : columns) {
                    Object v = row.get(c);
                    boolean amount = v instanceof Long;
                    PdfPCell cell = new PdfPCell(new Phrase(v == null ? "" : amount ? String.format("%,.2f", (Long) v / 100.0) : v.toString(),
                            FontFactory.getFont(FontFactory.HELVETICA, 8)));
                    if (amount) cell.setHorizontalAlignment(Element.ALIGN_RIGHT);
                    table.addCell(cell);
                }
            }
            pdf.add(table);
        }
        pdf.close();
        return out.toByteArray();
    }
}
