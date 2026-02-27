import path from 'path';
import { extractTextFromFile } from './src/main/ai/extractText';

async function run() {
    const pngPath = path.resolve('test.png');
    const pdfPath = path.resolve('test.pdf');
    const docxPath = path.resolve('test.docx');

    console.log('PDF:', await extractTextFromFile(pdfPath));
    console.log('DOCX:', await extractTextFromFile(docxPath));
}

run().catch(console.error);
