const https = require('https');
const fs = require('fs');

https.get('https://lh3.googleusercontent.com/d/19M3ugOeGgUlx3ygj5iXonzWiAn2-vQJQ', (response) => {
  if (response.statusCode === 200) {
    const file = fs.createWriteStream('./public/card-back.png');
    response.pipe(file);
    file.on('finish', () => {
      file.close();
      console.log('Download Completed');
    });
  } else {
    console.log('Failed:', response.statusCode);
  }
});
