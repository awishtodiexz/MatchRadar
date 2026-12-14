export const redactProfilePaths = (text: string) =>
  text.replace(/[a-z]:[\\/]+Users[\\/]+[^\\/\r\n]+/gi, '%USERPROFILE%');
