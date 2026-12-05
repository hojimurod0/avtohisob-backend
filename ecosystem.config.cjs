module.exports = {
  apps: [
    {
      name: 'avtohisob-backend',
      // .env, storage/ va loglar shu papkaga nisbatan o'qiladi — PM2 qayerdan chaqirilmasin.
      cwd: __dirname,
      script: 'dist/main.js',
      // Bitta nusxa shart: login (PIN) urinishlari bloki jarayon xotirasida.
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '600M',
      // Ishga tushib darhol yiqilsa cheksiz aylanmasin.
      min_uptime: '10s',
      max_restarts: 10,
      restart_delay: 3000,
      kill_timeout: 10000,
      env: {
        NODE_ENV: 'production',
      },
      error_file: './logs/pm2-err.log',
      out_file: './logs/pm2-out.log',
      merge_logs: true,
      time: false,
    },
  ],
};
