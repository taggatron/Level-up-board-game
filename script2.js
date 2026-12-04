import fs from 'fs';

async function download() {
  try {
    const res = await fetch('https://lh3.googleusercontent.com/d/19M3ugOeGgUlx3ygj5iXonzWiAn2-vQJQ');
    console.log(res.status);
    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    fs.writeFileSync('./public/card-back.png', buffer);
    console.log('Success');
  } catch(e) {
    console.error(e);
  }
}
download();
