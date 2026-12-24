/**
 * Icon generation script
 * Run with: node public/icons/generate-icons.cjs
 */

const fs = require('fs');
const path = require('path');

const svgPath = path.join(__dirname, 'icon.svg');
const svgContent = fs.readFileSync(svgPath, 'utf-8');

// Create simple placeholder PNG files (1x1 transparent pixels as base64)
const placeholderPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

const sizes = [192, 512];

sizes.forEach(size => {
  const outputPath = path.join(__dirname, `icon-${size}.png`);
  if (!fs.existsSync(outputPath)) {
    fs.writeFileSync(outputPath, placeholderPng);
    console.log(`Created placeholder: icon-${size}.png`);
  }
});

console.log('Icon generation complete. Replace placeholder PNGs with actual icons.');
console.log('Use: npx svgexport public/icons/icon.svg public/icons/icon-192.png 192:192');
console.log('Use: npx svgexport public/icons/icon.svg public/icons/icon-512.png 512:512');