const fs = require('fs');
const path = require('path');

// ANSI color codes
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RESET = '\x1b[0m';

function log(message, color = RESET) {
  console.log(`${color}${message}${RESET}`);
}

function extractVersionFromHook(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    
    // Match: const APP_VERSION = '1.0.1';
    const match = content.match(/const\s+APP_VERSION\s*=\s*['"]([^'"]+)['"]/);
    
    if (match && match[1]) {
      return match[1];
    }
    
    log(`⚠️  Could not find APP_VERSION in ${filePath}`, YELLOW);
    return null;
  } catch (error) {
    log(`❌ Error reading ${filePath}: ${error.message}`, RED);
    return null;
  }
}

function extractVersionFromJson(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const json = JSON.parse(content);
    
    if (json.version) {
      return json.version;
    }
    
    log(`⚠️  Could not find 'version' field in ${filePath}`, YELLOW);
    return null;
  } catch (error) {
    log(`❌ Error reading ${filePath}: ${error.message}`, RED);
    return null;
  }
}

function main() {
  log('\n🔍 Checking version consistency...\n');
  
  // Adjust these paths based on your project structure
  const hookPath = path.join(process.cwd(), 'src/hooks/useVersionCheck.ts'); // or .tsx
  const metaPath = path.join(process.cwd(), 'public/meta.json');
  
  // Check if files exist
  if (!fs.existsSync(hookPath)) {
    log(`❌ Hook file not found: ${hookPath}`, RED);
    process.exit(1);
  }
  
  if (!fs.existsSync(metaPath)) {
    log(`❌ Meta file not found: ${metaPath}`, RED);
    process.exit(1);
  }
  
  // Extract versions
  const hookVersion = extractVersionFromHook(hookPath);
  const metaVersion = extractVersionFromJson(metaPath);
  
  // Check if versions were found
  if (!hookVersion || !metaVersion) {
    log('\n❌ Failed to extract versions from files', RED);
    process.exit(1);
  }
  
  // Compare versions
  log(`useVersion hook: ${hookVersion}`);
  log(`meta.json:      ${metaVersion}\n`);
  
  if (hookVersion !== metaVersion) {
    log('❌ Version mismatch detected!', RED);
    log(`   Hook version: ${hookVersion}`, RED);
    log(`   Meta version: ${metaVersion}`, RED);
    log('\n💡 Please update both versions to match before committing.\n', YELLOW);
    process.exit(1);
  }
  
  log('✅ Version check passed! Both versions match.\n', GREEN);
  process.exit(0);
}

main();