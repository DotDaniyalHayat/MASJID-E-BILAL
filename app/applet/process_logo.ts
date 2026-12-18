import { Jimp } from 'jimp';
import path from 'path';

async function processLogo() {
  const inputPath = path.resolve('public/assets/aistudio/1797575561424_843fa24c.png');
  const outputPath = path.resolve('public/assets/aistudio/logo_transparent.png');

  console.log('Reading image from:', inputPath);
  const image = await Jimp.read(inputPath);

  image.scan(0, 0, image.bitmap.width, image.bitmap.height, (x, y, idx) => {
    const red = image.bitmap.data[idx + 0];
    const green = image.bitmap.data[idx + 1];
    const blue = image.bitmap.data[idx + 2];

    // If pixel is white or near-white (background)
    if (red > 220 && green > 220 && blue > 220) {
      image.bitmap.data[idx + 3] = 0; // Alpha = 0 (transparent)
    } else {
      // Make logo lines crisp white (#FFFFFF) for perfect contrast on dark blue glass
      image.bitmap.data[idx + 0] = 255;
      image.bitmap.data[idx + 1] = 255;
      image.bitmap.data[idx + 2] = 255;
      image.bitmap.data[idx + 3] = 255; // Opaque
    }
  });

  await image.write(outputPath as any);
  console.log('Saved transparent logo to:', outputPath);
}

processLogo().catch(err => {
  console.error('Error processing logo:', err);
  process.exit(1);
});
