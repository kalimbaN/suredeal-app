const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const { Readable } = require('stream');

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Configure multer for memory storage (no disk write)
const storage = multer.memoryStorage();
const upload = multer({ 
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/jpg', 'image/gif', 'image/webp'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only JPEG, PNG, GIF, WEBP are allowed.'));
    }
  }
});

class CloudinaryService {
  /**
   * Upload a single image to Cloudinary
   * @param {Buffer} buffer - Image buffer
   * @param {string} folder - Folder name in Cloudinary
   * @param {number} userId - User ID for the upload
   * @param {number} listingId - Listing ID for the upload
   * @returns {Promise<Object>} Upload result
   */
  async uploadImage(buffer, folder = 'connect250', userId, listingId) {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: `${folder}/user_${userId}/listing_${listingId}`,
          transformation: [
            { width: 1200, height: 1200, crop: 'limit' },
            { quality: 'auto' },
            { fetch_format: 'auto' }
          ],
          context: {
            user_id: userId.toString(),
            listing_id: listingId.toString(),
            uploaded_at: new Date().toISOString()
          }
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      );
      
      const readableStream = new Readable();
      readableStream.push(buffer);
      readableStream.push(null);
      readableStream.pipe(uploadStream);
    });
  }

  /**
   * Upload multiple images to Cloudinary
   * @param {Array} files - Array of file buffers
   * @param {string} folder - Folder name in Cloudinary
   * @param {number} userId - User ID
   * @param {number} listingId - Listing ID
   * @returns {Promise<Array>} Array of upload results
   */
  async uploadMultipleImages(files, folder, userId, listingId) {
    const uploadPromises = files.map(file => 
      this.uploadImage(file.buffer, folder, userId, listingId)
    );
    return Promise.all(uploadPromises);
  }

  /**
   * Delete an image from Cloudinary by public ID
   * @param {string} publicId - Cloudinary public ID of the image
   * @returns {Promise<Object>} Delete result
   */
  async deleteImage(publicId) {
    try {
      const result = await cloudinary.uploader.destroy(publicId);
      return { success: result.result === 'ok', result };
    } catch (error) {
      console.error('Cloudinary delete error:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Delete multiple images from Cloudinary
   * @param {Array} publicIds - Array of public IDs
   * @returns {Promise<Array>} Array of delete results
   */
  async deleteMultipleImages(publicIds) {
    const deletePromises = publicIds.map(publicId => this.deleteImage(publicId));
    return Promise.all(deletePromises);
  }

  /**
   * Get multer upload middleware for single file
   */
  getSingleUpload() {
    return upload.single('image');
  }

  /**
   * Get multer upload middleware for multiple files
   */
  getMultipleUpload(maxCount = 5) {
    return upload.array('images', maxCount);
  }
}

module.exports = new CloudinaryService();