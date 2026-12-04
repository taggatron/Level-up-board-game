const fs = require('fs');
const stats = fs.statSync('public/card-back.png');
console.log(stats.size);
