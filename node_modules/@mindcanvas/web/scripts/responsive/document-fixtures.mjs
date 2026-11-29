import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";

export async function samplePdf(pageCount = 2) {
  const pdf = await PDFDocument.create();
  for (let page = 1; page <= pageCount; page++) {
    const landscape = pageCount > 2 && page % 2 === 0;
    const sheet = pdf.addPage(landscape ? [842, 595] : [595, 842]);
    sheet.drawText("MindCanvas QA page " + page, { x: 36, y: sheet.getHeight() - 82 });
  }
  return pdf.saveAsBase64({ dataUri: true });
}

export async function sampleDocx() {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file("_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  const pages = [1, 2, 3].map(page => (page === 1 ? "" : '<w:p><w:r><w:br w:type="page"/></w:r></w:p>') +
    Array.from({ length: 18 }, (_, row) => '<w:p><w:r><w:t>Sample page ' + page + ', line ' + row + '</w:t></w:r></w:p>').join("")).join("");
  zip.file("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + pages +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:bottom="1440" w:left="1440" w:right="1440"/></w:sectPr></w:body></w:document>');
  return zip.generateAsync({ type: "base64" });
}
