const YTDlpWrap = require('yt-dlp-wrap').default;
// or
// const { default: YTDlpWrap } = require('yt-dlp-wrap');

const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

// Initialize yt-dlp wrapper
const ytdlp = new YTDlpWrap();

// Clip specifications
const clipRequests = [

    {
        name: "The Reality Check on AGI Claims",
        startTime: "38:54",
        endTime: "41:11"  // Added 7 seconds to original end time of 41:04
    }
];

// Enhanced function to get video info and handle errors better
async function getVideoTitle(youtubeUrl) {
    try {
        // Use yt-dlp to get video info in JSON format for more reliable parsing
        const { stdout } = await execPromise(`yt-dlp --print "%(title)s" --no-warnings "${youtubeUrl}"`);
        
        // Clean the title more consistently
        return stdout.trim()
            .replace(/[<>:"/\\|?*]/g, '') // Remove Windows-forbidden characters
            .replace(/[^\w\s.-]/g, '') // Keep only word chars, spaces, dots, hyphens
            .replace(/\s+/g, '_') // Replace spaces with underscores
            .replace(/-+/g, '-') // Replace multiple hyphens with single hyphen
            .substring(0, 100); // Limit length
    } catch (error) {
        console.error('Error getting video title:', error.message);
        const videoId = youtubeUrl.includes('youtu.be') 
            ? youtubeUrl.split('/').pop().split('?')[0]
            : youtubeUrl.split('v=')[1]?.split('&')[0] || 'unknown';
        return `video_${videoId}`;
    }
}

// Function to download YouTube video with better error handling and format selection
async function downloadYoutubeVideo(outputPath, youtubeUrl) {
    try {
        // Check if the file already exists
        if (fs.existsSync(outputPath)) {
            console.log('Video already downloaded, skipping download...');
            return outputPath;
        }

        console.log(`Downloading video from ${youtubeUrl}...`);
        
        // Try multiple download strategies in order of preference
        const downloadStrategies = [
            // Strategy 1: Best mp4 format (original strategy)
            `yt-dlp -f "best[ext=mp4]" --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 2: Try with format code 22 (common YouTube 720p)
            `yt-dlp -f 22 --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 3: Try with format code 18 (common YouTube 360p)
            `yt-dlp -f 18 --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 4: Try bestvideo+bestaudio with merge
            `yt-dlp -f "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best" --merge-output-format mp4 --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 5: Use format 'best' with any container
            `yt-dlp -f "best" --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 6: Use dedicated formats for common platforms
            `yt-dlp -f "(298+140)[ext=mp4]/(299+140)[ext=mp4]/(137+140)[ext=mp4]/(136+140)[ext=mp4]/(best)" --merge-output-format mp4 --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 7: Try with cookies from browser (if user has cookies.txt)
            `yt-dlp --cookies cookies.txt -f "best[ext=mp4]/best" --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 8: Try with different user agent
            `yt-dlp --user-agent "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36" -f "best[ext=mp4]/best" --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 9: Try with a different extractor
            `yt-dlp --extractor-args "youtube:player_client=android" -f "best[ext=mp4]/best" --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`,
            
            // Strategy 10: Most basic format as fallback
            `yt-dlp -f "worst[ext=mp4]/worst" --no-check-certificate --output "${outputPath}" "${youtubeUrl}"`
        ];

        let lastError;
        
        for (let i = 0; i < downloadStrategies.length; i++) {
            const command = downloadStrategies[i];
            console.log(`Trying download strategy ${i + 1}/${downloadStrategies.length}...`);
            
            try {
                await execPromise(command);
                
                // Verify the file exists and has content
                if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 0) {
                    console.log(`Download completed successfully using strategy ${i + 1}`);
                    console.log(`Video saved to: ${outputPath}`);
                    return outputPath;
                } else {
                    throw new Error('Download completed but file is missing or empty');
                }
            } catch (error) {
                console.log(`Strategy ${i + 1} failed:`, error.message.split('\n')[0]);
                lastError = error;
                
                // If it's the last strategy, we'll throw the error
                if (i === downloadStrategies.length - 1) {
                    throw lastError;
                }
            }
        }
        
    } catch (error) {
        console.error('All download strategies failed. Last error:', error.message);
        
        // Try one more approach: using the YouTube API directly via library
        try {
            console.log('Attempting download via yt-dlp-wrap library as final fallback...');
            const tempFilePath = outputPath + '.temp';
            
            // Use the library directly with minimum arguments
            await ytdlp.execPromise([
                youtubeUrl,
                '-o', tempFilePath,
                '--no-check-certificate',
                '--no-warnings'
            ]);
            
            // If we reached here, it worked. Now rename if needed
            if (fs.existsSync(tempFilePath) && fs.statSync(tempFilePath).size > 0) {
                fs.renameSync(tempFilePath, outputPath);
                console.log('Download via library successful!');
                console.log(`Video saved to: ${outputPath}`);
                return outputPath;
            }
        } catch (libraryError) {
            console.error('Library fallback also failed:', libraryError.message);
        }
        
        // Provide helpful troubleshooting information
        console.log('\n--- Troubleshooting Steps ---');
        console.log('1. Update yt-dlp: pip install --upgrade yt-dlp');
        console.log('2. Check available formats: yt-dlp --list-formats', youtubeUrl);
        console.log('3. Try downloading manually with: yt-dlp', youtubeUrl);
        console.log('4. The video might be region-locked or age-restricted');
        console.log('5. If age-restricted, create a cookies.txt file from your browser');
        
        throw error;
    }
}

// Alternative function to check available formats first
async function checkAvailableFormats(youtubeUrl) {
    try {
        const { stdout } = await execPromise(`yt-dlp --list-formats "${youtubeUrl}"`);
        console.log('Available formats:');
        console.log(stdout);
        return stdout;
    } catch (error) {
        console.error('Error checking formats:', error.message);
        throw error;
    }
}

// Function to create clips
async function createClip(inputFile, outputFile, startTime, endTime) {
    try {
        console.log(`Creating clip from ${startTime} to ${endTime}...`);
        
        // Convert time format (MM:SS or HH:MM:SS) to seconds
        const timeToSeconds = (timeStr) => {
            const parts = timeStr.split(':').map(Number);
            if (parts.length === 2) {
                return parts[0] * 60 + parts[1];  // MM:SS format
            }
            return parts[0] * 3600 + parts[1] * 60 + parts[2];  // HH:MM:SS format
        };

        const startSeconds = timeToSeconds(startTime);
        const endSeconds = timeToSeconds(endTime);
        const duration = endSeconds - startSeconds;
        
        // Make sure the output directory exists
        const dir = path.dirname(outputFile);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        
        // First, let's check the input file's audio streams
        const probeCommand = `ffprobe -v error -select_streams a -show_entries stream=codec_name -of default=noprint_wrappers=1:nokey=1 "${inputFile}"`;
        const { stdout: audioCodec } = await execPromise(probeCommand);
        console.log('Audio codec detected:', audioCodec.trim());
        
        // Use ffmpeg with explicit audio handling
        const command = `ffmpeg -i "${inputFile}" -ss ${startTime} -t ${duration} -map 0:v -map 0:a -c:v libx264 -preset ultrafast -c:a aac -b:a 192k "${outputFile}" -y`;
        
        await execPromise(command);
        console.log(`Clip saved to: ${outputFile}`);
        return outputFile;
    } catch (error) {
        console.error('Clipping error:', error.message);
        throw error;
    }
}

// Main function to process video and create clips
async function processVideo() {
    try {
        const youtubeUrl = "https://youtu.be/0RkNkGihrvc?si=3Oe1hFWfZM47LrSp";
        
        // First try to check available formats for better debugging
        try {
            console.log("Checking available formats for video...");
            await checkAvailableFormats(youtubeUrl);
        } catch (formatError) {
            console.log("Could not check formats, continuing anyway:", formatError.message);
        }
        
        // Get video title to use as directory name
        console.log("Getting video title...");
        const videoTitle = await getVideoTitle(youtubeUrl);
        console.log(`Video title: ${videoTitle}`);
        
        // Create video-specific directories
        const downloadsDir = path.join(__dirname, 'downloads');
        const videoDir = path.join(downloadsDir, videoTitle);
        const clipsDir = path.join(videoDir, 'clips');
        
        // Create directories if they don't exist
        [downloadsDir, videoDir, clipsDir].forEach(dir => {
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
        });
        
        // Download full video into video-specific directory
        const videoFilePath = path.join(videoDir, 'full_video.mp4');
        await downloadYoutubeVideo(videoFilePath, youtubeUrl);
        
        // Create each clip in the video-specific clips directory
        for (const clip of clipRequests) {
            const { name, startTime, endTime } = clip;
            const sanitizedName = name.replace(/[^\w\s]/gi, '_');
            const outputPath = path.join(clipsDir, `${sanitizedName}.mp4`);
            
            await createClip(videoFilePath, outputPath, startTime, endTime);
        }
        
        console.log("All clips processed successfully!");
        
        // Optional: Delete the full video to save space
        console.log("Removing full video to save space...");
        fs.unlinkSync(videoFilePath);
        console.log("Full video removed");
        
    } catch (error) {
        console.error("Error in processing:", error.message);
        if (error.stack) {
            console.error(error.stack);
        }
    }
}

// Run the process
processVideo();