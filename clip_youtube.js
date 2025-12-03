require("dotenv").config();
const youtubedl = require('youtube-dl-exec');
// Create a yt-dlp instance pointing to the binary
const ytdlp = youtubedl.create('yt-dlp');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

/**
 * Extracts information about a YouTube video
 * @param {string} url YouTube URL
 * @returns {Promise<Object>} Video information including title
 */
async function getVideoInfo(url) {
    try {
        console.log('Starting video information fetch...');
        console.log('URL being processed:', url);
        
        console.log('Initializing yt-dlp with options...');
        const options = {
            dumpJson: true,
            noCheckCertificates: true,
            noWarnings: true,
            preferFreeFormats: true,
            skipDownload: true,
            forceIpv4: true,
            // Add user agent to prevent blocking
            addHeader: ['User-Agent:Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36']
        };
        console.log('Options set:', JSON.stringify(options));

        console.log('Calling yt-dlp...');
        console.log('If this hangs, the issue is with the yt-dlp binary or YouTube restrictions');
        
        // Add a timeout to prevent hanging indefinitely
        let timeoutId;
        const timeoutPromise = new Promise((_, reject) => {
            timeoutId = setTimeout(() => reject(new Error('yt-dlp call timed out after 30 seconds')), 30000);
        });
        
        const ytdlPromise = ytdlp(url, options);
        
        // Race between the actual call and the timeout
        const videoInfo = await Promise.race([ytdlPromise, timeoutPromise]);
        
        // Clear timeout if ytdlPromise resolves first
        clearTimeout(timeoutId);
        
        console.log('yt-dlp call completed');

        const result = {
            title: videoInfo.title.replace(/[^\w\s]/gi, ''),
            duration: videoInfo.duration,
            id: videoInfo.id,
            thumbnail: videoInfo.thumbnail
        };
        console.log('Video info processed successfully:', result);

        return result;
    } catch (error) {
        console.error('Detailed error in getVideoInfo:', error);
        console.error('Error stack trace:', error.stack);
        
        console.log('\nTROUBLESHOOTING TIPS:');
        console.log('1. Make sure yt-dlp is installed: brew install yt-dlp (for Mac)');
        console.log('2. YouTube may be blocking your requests - try later or with a VPN');
        console.log('3. Try running yt-dlp manually from the command line to see if it works');
        
        throw error;
    }
}

/**
 * Downloads the entire YouTube video
 * @param {string} url YouTube URL
 * @param {string} downloadDir Directory to save the video
 * @returns {Promise<string>} Path to the downloaded video
 */
async function downloadVideo(url, downloadDir) {
    try {
        console.log('Downloading video...');
        
        // Create a sanitized filename based on timestamp
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const outputPath = path.join(downloadDir, `full_video_${timestamp}.mp4`);

        await ytdlp(url, {
            output: outputPath,
            format: 'best[ext=mp4]/best',
            noCheckCertificates: true,
            noWarnings: true,
            preferFreeFormats: true,
            addHeader: [
                'referer:youtube.com',
                'user-agent:Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
            ]
        });

        console.log('Video download completed!');
        return outputPath;
    } catch (error) {
        console.error('Error downloading video:', error.message);
        throw error;
    }
}

/**
 * Clips a video between specified start and end times
 * @param {string} inputPath Path to the input video
 * @param {string} outputPath Path to save the output clip
 * @param {string} startTime Start time in format "HH:MM:SS"
 * @param {string} endTime End time in format "HH:MM:SS"
 * @returns {Promise<void>}
 */
async function clipVideo(inputPath, outputPath, startTime, endTime) {
    try {
        console.log(`Clipping video from ${startTime} to ${endTime}...`);

        // Convert startTime and endTime to seconds if they're in MM:SS format
        const startTimeSeconds = convertTimeToSeconds(startTime);
        const endTimeSeconds = convertTimeToSeconds(endTime);
        
        // Calculate duration in seconds
        const durationSeconds = endTimeSeconds - startTimeSeconds;
        
        if (durationSeconds <= 0) {
            throw new Error('End time must be after start time');
        }
        
        // Use FFmpeg to clip the video
        const command = `ffmpeg -i "${inputPath}" -ss ${startTime} -t ${durationSeconds} -c:v libx264 -c:a aac -strict experimental "${outputPath}" -y`;
        
        await execPromise(command);
        console.log('Video clipping completed!');
    } catch (error) {
        console.error('Error clipping video:', error.message);
        throw error;
    }
}

/**
 * Converts time in format "MM:SS" or "HH:MM:SS" to seconds
 * @param {string} time Time string
 * @returns {number} Time in seconds
 */
function convertTimeToSeconds(time) {
    const parts = time.split(':').map(Number);
    let seconds = 0;
    
    if (parts.length === 3) {
        // HH:MM:SS format
        seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
        // MM:SS format
        seconds = parts[0] * 60 + parts[1];
    } else {
        // Assume it's already in seconds
        seconds = parseFloat(time);
    }
    
    return seconds;
}

/**
 * Main function to process a YouTube URL and clip it
 * @param {string} url YouTube URL
 * @param {string} startTime Start time
 * @param {string} endTime End time
 */
async function processVideoClip(url, startTime, endTime) {
    try {
        // Get video info
        const videoInfo = await getVideoInfo(url);
        const videoTitle = videoInfo.title;
        
        // Create video-specific directory in downloads folder
        const downloadsDir = path.join(__dirname, 'downloads');
        if (!fs.existsSync(downloadsDir)) {
            fs.mkdirSync(downloadsDir);
        }
        
        const videoDir = path.join(downloadsDir, videoTitle);
        if (!fs.existsSync(videoDir)) {
            fs.mkdirSync(videoDir, { recursive: true });
        }
        
        // Download the full video
        const fullVideoPath = await downloadVideo(url, videoDir);
        
        // Create a filename for the clip with timestamp info
        const clipFilename = `clip_${startTime.replace(/:/g, '-')}_to_${endTime.replace(/:/g, '-')}.mp4`;
        const clipPath = path.join(videoDir, clipFilename);
        
        // Clip the video
        await clipVideo(fullVideoPath, clipPath, startTime, endTime);
        
        console.log(`Clip saved to: ${clipPath}`);
        
        // Optionally, remove the full video to save space
        // Uncomment the following lines if you want to delete the full video after clipping
        console.log('Removing full video to save space...');
        fs.unlinkSync(fullVideoPath);
        console.log('Full video removed.');
        
        return {
            videoTitle,
            clipPath
        };
    } catch (error) {
        console.error('Error:', error.message);
        process.exit(1);
    }
}

/**
 * Process multiple clips from a single YouTube video
 * @param {string} url YouTube URL
 * @param {Array<Object>} clipRequests Array of clip requests with format {name: string, startTime: string, endTime: string}
 * @returns {Promise<Array<Object>>} Array of processed clips with their paths
 */
async function processMultipleClips(url, clipRequests) {
    try {
        // Get video info
        const videoInfo = await getVideoInfo(url);
        const videoTitle = videoInfo.title;
        
        // Create video-specific directory in downloads folder
        const downloadsDir = path.join(__dirname, 'downloads');
        if (!fs.existsSync(downloadsDir)) {
            fs.mkdirSync(downloadsDir);
        }
        
        const videoDir = path.join(downloadsDir, videoTitle);
        if (!fs.existsSync(videoDir)) {
            fs.mkdirSync(videoDir, { recursive: true });
        }
        
        // Download the full video once
        console.log('Downloading video once for all clips...');
        const fullVideoPath = await downloadVideo(url, videoDir);
        
        // Process each clip request
        const results = [];
        for (const clipRequest of clipRequests) {
            const { name, startTime, endTime } = clipRequest;
            
            // Create a filename for the clip with name and timestamp info
            const sanitizedName = name.replace(/[^\w\s]/gi, '_');
            const clipFilename = `${sanitizedName}_${startTime.replace(/:/g, '-')}_to_${endTime.replace(/:/g, '-')}.mp4`;
            const clipPath = path.join(videoDir, clipFilename);
            
            // Clip the video
            console.log(`Processing clip: "${name}" from ${startTime} to ${endTime}`);
            await clipVideo(fullVideoPath, clipPath, startTime, endTime);
            
            console.log(`Clip saved to: ${clipPath}`);
            
            results.push({
                name,
                videoTitle,
                clipPath
            });
        }
        
        // Remove the full video to save space
        console.log('Removing full video to save space...');
        fs.unlinkSync(fullVideoPath);
        console.log('Full video removed.');
        
        return results;
    } catch (error) {
        console.error('Error:', error.message);
        throw error;
    }
}

// Example usage function
function example() {
    // Example clip requests
    const clipRequests = [
        { name: "Clip 1", startTime: "00:01:30", endTime: "00:02:15" },
        { name: "Clip 2", startTime: "00:05:00", endTime: "00:06:30" },
        { name: "Clip 3", startTime: "00:10:00", endTime: "00:11:45" }
    ];
    
    // Process multiple clips from a single video
    const youtubeUrl = "https://www.youtube.com/watch?v=example";
    processMultipleClips(youtubeUrl, clipRequests)
        .then(results => {
            console.log('All clips processed successfully!');
            console.log(results);
        })
        .catch(error => {
            console.error('Error processing clips:', error.message);
        });
}

// Export functions for use in other scripts
module.exports = {
    processMultipleClips,
    processVideoClip,
    getVideoInfo,
    downloadVideo,
    clipVideo,
    convertTimeToSeconds
}; 