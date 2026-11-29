import React, { useState, useEffect } from 'react';
import {
  Platform,
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Switch,
} from 'react-native';
import { router } from 'expo-router';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { Input } from '../../src/components/ui/Input';
import { Button } from '../../src/components/ui/Button';
import { Card } from '../../src/components/ui/Card';
import { StorageImage } from '../../src/components/ui/StorageImage';
import { AllergenPicker } from '../../src/features/listings/components/AllergenPicker';
import { useAuth } from '../../src/features/auth/hooks/useAuth';
import { useListings } from '../../src/features/listings/hooks/useListings';
import { useDraftListingStore } from '../../src/stores/draftListingStore';
import { pickListingImage, uploadListingImage } from '../../src/lib/storage';
import { createListingSchema } from '../../src/features/listings/schemas/listingSchema';
import { showAppAlert } from '../../src/utils/appAlert';
import { toSafeErrorMessage } from '../../src/utils/safeError';
import {
  createThrottledNominatimReverseGeocoder,
  looksLikeExactStreetAddress,
} from '../../src/utils/geocoding';
import { FoodType, Allergen } from '../../src/types/models';

const reverseGeocodeWebThrottled = createThrottledNominatimReverseGeocoder();

const FOOD_TYPES: { label: string; value: FoodType }[] = [
  { label: 'Vegetarian', value: 'vegetarian' },
  { label: 'Vegan', value: 'vegan' },
  { label: 'Non-Vegetarian', value: 'non_vegetarian' },
];

const COMMON_UNITS = ['portions', 'servings', 'boxes', 'meals', 'kg'];

export default function CreateListingScreen() {
  const { isLoggedIn, user } = useAuth();
  const { createListing, isCreating } = useListings();
  const { loadDraft, updateDraft, clearDraft } = useDraftListingStore();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [foodType, setFoodType] = useState<FoodType>('vegetarian');
  const [totalQuantity, setTotalQuantity] = useState('4');
  const [unit, setUnit] = useState('portions');
  const [prepAgoHours, setPrepAgoHours] = useState('1');
  const [safeAheadHours, setSafeAheadHours] = useState('4');
  const [storageInstructions, setStorageInstructions] = useState('');
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [addressApprox, setAddressApprox] = useState('');
  const [addressExact, setAddressExact] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [safetyAgreed, setSafetyAgreed] = useState(false);
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});

  // Initialize draft asynchronously from store
  useEffect(() => {
    let active = true;
    loadDraft().then(() => {
      if (!active) return;
      const latestDraft = useDraftListingStore.getState().draft;
      setTitle(latestDraft.title || '');
      setDescription(latestDraft.description || '');
      setFoodType(latestDraft.foodType || 'vegetarian');
      setTotalQuantity(latestDraft.totalQuantity || '4');
      setUnit(latestDraft.unit || 'portions');
      setPrepAgoHours(latestDraft.preparationHoursAgo ? String(latestDraft.preparationHoursAgo) : '1');
      setSafeAheadHours(latestDraft.safePickupHoursAhead ? String(latestDraft.safePickupHoursAhead) : '4');
      setStorageInstructions(latestDraft.storageInstructions || 'Keep refrigerated until pickup.');
      setAllergens(latestDraft.allergens || []);
      setAddressApprox(latestDraft.addressApprox || '');
      setAddressExact(latestDraft.addressExact || '');
      setLatitude(typeof latestDraft.latitude === 'number' ? latestDraft.latitude : null);
      setLongitude(typeof latestDraft.longitude === 'number' ? latestDraft.longitude : null);
      setImages(latestDraft.images || []);
    });
    return () => {
      active = false;
    };
  }, [loadDraft]);

  // Auto-sync form changes to offline draft
  const syncDraft = (field: string, val: any) => {
    updateDraft({ [field]: val });
  };

  const handleDetectLocation = async () => {
    setGpsError(null);
    setGpsStatus(null);
    setDetectingLocation(true);

    try {
      let lat: number;
      let lng: number;

      if (Platform.OS === 'web') {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
          throw new Error('Browser geolocation is not supported in this browser.');
        }

        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: false,
            timeout: 15000,
            maximumAge: 60000,
          });
        });

        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } else {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          showAppAlert(
            'Permission Denied',
            'Location permission is required to detect nearby coordinates.'
          );
          setGpsError('Location permission denied.');
          return;
        }

        const loc = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        lat = loc.coords.latitude;
        lng = loc.coords.longitude;
      }

      setLatitude(lat);
      setLongitude(lng);
      syncDraft('latitude', lat);
      syncDraft('longitude', lng);
      setGpsStatus(`GPS captured (${lat.toFixed(4)}, ${lng.toFixed(4)})`);

      // Reverse geocode separately so geocoder unavailability never discards captured coordinates
      try {
        if (Platform.OS === 'web') {
          const geo = await reverseGeocodeWebThrottled(lat, lng);
          if (geo) {
            if (!addressApprox.trim() && geo.addressApprox) {
              setAddressApprox(geo.addressApprox);
              syncDraft('addressApprox', geo.addressApprox);
            }
            if (!addressExact.trim() && geo.addressExact) {
              setAddressExact(geo.addressExact);
              syncDraft('addressExact', geo.addressExact);
            }
          }
        } else {
          const geocode = await Location.reverseGeocodeAsync({
            latitude: lat,
            longitude: lng,
          });
          if (geocode && geocode.length > 0) {
            const place = geocode[0];
            const approx = `${
              place.subregion || place.district || place.city || 'Neighborhood'
            }, near ${place.street || 'Central'}`;
            const exact = `${place.streetNumber || ''} ${place.street || ''}, ${
              place.city || ''
            }`.trim();
            if (!addressApprox.trim()) {
              setAddressApprox(approx);
              syncDraft('addressApprox', approx);
            }
            if (!addressExact.trim() && exact) {
              setAddressExact(exact);
              syncDraft('addressExact', exact);
            }
          }
        }
      } catch (geoErr) {
        console.warn('Reverse geocoding failed (coordinates still saved):', geoErr);
      }
    } catch (e: any) {
      console.warn('Location detection failed:', e);
      const errMsg =
        e?.code === 1
          ? 'Browser location permission was denied. Allow location access in your browser address bar or enter your address manually.'
          : e?.code === 3
          ? 'Location lookup timed out. Please try again or enter your address manually.'
          : e?.message || 'Unable to capture GPS location. Please enter your address manually.';
      setGpsError(errMsg);
      showAppAlert('Location Error', errMsg);
    } finally {
      setDetectingLocation(false);
    }
  };

  const handleAddPhoto = async () => {
    try {
      const uri = await pickListingImage();
      if (!uri) return;

      if (!user) {
        showAppAlert('Sign In Required', 'Please sign in to upload listing photos.');
        return;
      }

      setUploadingImage(true);
      const uploaded = await uploadListingImage(uri, user.id);
      const updated = [...images, uploaded.url];
      setImages(updated);
      syncDraft('images', updated);
    } catch (e: any) {
      showAppAlert('Upload Error', toSafeErrorMessage(e, 'Could not upload photo.'));
    } finally {
      setUploadingImage(false);
    }
  };

  const handleRemovePhoto = (index: number) => {
    const updated = images.filter((_, i) => i !== index);
    setImages(updated);
    syncDraft('images', updated);
  };

  const handleSubmit = async () => {
    setErrors({});
    setSubmitError(null);

    if (!isLoggedIn) {
      showAppAlert('Sign In Required', 'Please sign in to donate food.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign In', onPress: () => router.push('/(auth)/login') },
      ]);
      return;
    }

    const qtyNum = parseFloat(totalQuantity);
    const prepAgo = parseFloat(prepAgoHours) || 0;
    const safeAhead = parseFloat(safeAheadHours) || 4;
    const resolvedLat = latitude ?? 37.7749;
    const resolvedLng = longitude ?? -122.4194;

    const validation = createListingSchema.safeParse({
      title,
      description,
      foodType,
      totalQuantity: isNaN(qtyNum) ? 0 : qtyNum,
      unit,
      preparationHoursAgo: prepAgo,
      safePickupHoursAhead: safeAhead,
      storageInstructions,
      allergens,
      addressApprox,
      addressExact,
      latitude: resolvedLat,
      longitude: resolvedLng,
      images,
      safetyAgreement: safetyAgreed,
    });

    if (!validation.success) {
      const fieldErrors: { [key: string]: string } = {};
      validation.error.issues.forEach((err) => {
        if (err.path[0]) fieldErrors[err.path[0].toString()] = err.message;
      });
      setErrors(fieldErrors);

      const firstError = validation.error.issues[0]?.message;
      setSubmitError(firstError || 'Please check the highlighted fields.');
      showAppAlert('Validation Error', firstError || 'Please check the highlighted fields.');
      return;
    }

    const prepTimeIso = new Date(Date.now() - prepAgo * 3600 * 1000).toISOString();
    const safeDeadlineIso = new Date(Date.now() + safeAhead * 3600 * 1000).toISOString();

    try {
      await createListing({
        title,
        description,
        foodType,
        totalQuantity: qtyNum,
        unit,
        preparationTime: prepTimeIso,
        safePickupDeadline: safeDeadlineIso,
        storageInstructions,
        allergens,
        addressApprox,
        addressExact,
        latitude: resolvedLat,
        longitude: resolvedLng,
        images,
      });

      await clearDraft();
      setGpsStatus(null);
      showAppAlert(
        'Listing Published!',
        'Your surplus food has been posted and is now discoverable by nearby neighbors.',
        [
          {
            text: 'View My Activity',
            onPress: () => router.push('/(tabs)/activity'),
          },
        ]
      );
    } catch (e: any) {
      const msg = toSafeErrorMessage(e, 'Could not post listing.');
      setSubmitError(msg);
      showAppAlert('Creation Failed', msg);
    }
  };

  if (!isLoggedIn) {
    return (
      <View style={styles.centerContainer}>
        <Ionicons name="restaurant-outline" size={64} color="#16a34a" />
        <Text style={styles.emptyTitle}>Share Surplus Cooked Food</Text>
        <Text style={styles.emptySubtitle}>
          Sign in or create an account to share meals with your community and prevent food waste.
        </Text>
        <Button
          title="Sign In to Donate"
          onPress={() => router.push('/(auth)/login')}
          style={{ width: '80%', marginTop: 16 }}
        />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Card style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>1. Dish Information</Text>

        <Input
          label="Food Name / Title *"
          placeholder="e.g. Freshly Baked Vegetable Lasagna"
          value={title}
          onChangeText={(v) => {
            setTitle(v);
            syncDraft('title', v);
          }}
          error={errors.title}
        />

        <Input
          label="Description *"
          placeholder="Describe ingredients, cooking style, packaging, and any side items..."
          value={description}
          onChangeText={(v) => {
            setDescription(v);
            syncDraft('description', v);
          }}
          multiline
          numberOfLines={3}
          error={errors.description}
        />

        <Text style={styles.fieldLabel}>Dietary Category *</Text>
        <View style={styles.foodTypeRow}>
          {FOOD_TYPES.map((t) => (
            <TouchableOpacity
              key={t.value}
              onPress={() => {
                setFoodType(t.value);
                syncDraft('foodType', t.value);
              }}
              style={[
                styles.foodTypeBtn,
                foodType === t.value && styles.foodTypeBtnSelected,
              ]}
            >
              <Text
                style={[
                  styles.foodTypeBtnText,
                  foodType === t.value && styles.foodTypeBtnTextSelected,
                ]}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.row}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Input
              label="Quantity *"
              placeholder="e.g. 4"
              value={totalQuantity}
              onChangeText={(v) => {
                setTotalQuantity(v);
                syncDraft('totalQuantity', v);
              }}
              keyboardType="numeric"
              error={errors.totalQuantity}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>Unit *</Text>
            <View style={styles.unitPicker}>
              {COMMON_UNITS.slice(0, 3).map((u) => (
                <TouchableOpacity
                  key={u}
                  onPress={() => {
                    setUnit(u);
                    syncDraft('unit', u);
                  }}
                  style={[styles.unitBtn, unit === u && styles.unitBtnSelected]}
                >
                  <Text
                    style={[
                      styles.unitBtnText,
                      unit === u && styles.unitBtnTextSelected,
                    ]}
                  >
                    {u}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      </Card>

      <Card style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>2. Food Safety & Storage</Text>

        <View style={styles.row}>
          <View style={{ flex: 1, marginRight: 10 }}>
            <Input
              label="Cooked (hours ago)"
              value={prepAgoHours}
              onChangeText={(v) => {
                setPrepAgoHours(v);
                syncDraft('preparationHoursAgo', parseFloat(v) || 0);
              }}
              keyboardType="numeric"
              helper="When was it cooked?"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Input
              label="Safe For (hours ahead) *"
              value={safeAheadHours}
              onChangeText={(v) => {
                setSafeAheadHours(v);
                syncDraft('safePickupHoursAhead', parseFloat(v) || 4);
              }}
              keyboardType="numeric"
              helper="Pickup deadline"
              error={errors.safePickupHoursAhead}
            />
          </View>
        </View>

        <Input
          label="Storage & Reheating Instructions *"
          placeholder="e.g. Kept in sealed container in fridge. Microwave for 2 mins."
          value={storageInstructions}
          onChangeText={(v) => {
            setStorageInstructions(v);
            syncDraft('storageInstructions', v);
          }}
          multiline
          numberOfLines={2}
          error={errors.storageInstructions}
        />

        <AllergenPicker
          selectedAllergens={allergens}
          onChange={(newAllergens) => {
            setAllergens(newAllergens);
            syncDraft('allergens', newAllergens);
          }}
        />
      </Card>

      <Card style={styles.sectionCard}>
        <View style={styles.headerBetween}>
          <Text style={styles.sectionTitle}>3. Pickup Location</Text>
          <TouchableOpacity
            onPress={handleDetectLocation}
            style={styles.gpsBtn}
            disabled={detectingLocation}
          >
            <Ionicons name="navigate-outline" size={14} color="#16a34a" />
            <Text style={styles.gpsBtnText}>
              {detectingLocation ? 'Locating...' : 'Use Current GPS'}
            </Text>
          </TouchableOpacity>
        </View>

        {gpsStatus && (
          <Text style={styles.gpsSuccessText}>{gpsStatus}</Text>
        )}
        {gpsError && (
          <Text style={styles.gpsErrorText}>{gpsError}</Text>
        )}

        <Input
          label="Approximate Area (Public) *"
          placeholder="e.g. Sunset District, near 19th Ave"
          value={addressApprox}
          onChangeText={(v) => {
            setAddressApprox(v);
            syncDraft('addressApprox', v);
          }}
          helper="Shown publicly in the discovery feed. Never include house, flat, or apartment numbers."
          error={errors.addressApprox}
        />

        {looksLikeExactStreetAddress(addressApprox) && (
          <Text style={styles.privacyWarnText}>
            Privacy tip: Your public area looks like a street or unit number. Consider using only a neighborhood or cross-street here and keeping the full street address below.
          </Text>
        )}

        <Text style={styles.attributionText}>
          Address lookup powered by OpenStreetMap contributors.
        </Text>

        <Input
          label="Exact Pickup Address (Hidden Until Approved) *"
          placeholder="e.g. 1420 19th Ave, Apt 3B, buzzer #12"
          value={addressExact}
          onChangeText={(v) => {
            setAddressExact(v);
            syncDraft('addressExact', v);
          }}
          helper="Revealed strictly to receivers you approve."
          error={errors.addressExact}
        />
      </Card>

      <Card style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>4. Photos (Optional)</Text>
        <Text style={styles.subtext}>
          Show recipients the packaging and portions. EXIF GPS metadata is stripped before upload.
        </Text>

        <View style={styles.photoRow}>
          {images.map((imgUri, index) => (
            <View key={index} style={styles.photoThumbWrapper}>
              <StorageImage uri={imgUri} style={styles.photoThumb} />
              <TouchableOpacity
                onPress={() => handleRemovePhoto(index)}
                style={styles.photoDeleteBtn}
              >
                <Ionicons name="close-circle" size={20} color="#dc2626" />
              </TouchableOpacity>
            </View>
          ))}

          {images.length < 3 && (
            <TouchableOpacity
              onPress={handleAddPhoto}
              style={styles.addPhotoBox}
              disabled={uploadingImage}
            >
              <Ionicons
                name={uploadingImage ? 'hourglass-outline' : 'camera-outline'}
                size={28}
                color="#6b7280"
              />
              <Text style={styles.addPhotoText}>
                {uploadingImage ? 'Uploading...' : 'Add Photo'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </Card>

      <Card style={[styles.sectionCard, styles.safetyCard]}>
        <View style={styles.safetyRow}>
          <Switch
            value={safetyAgreed}
            onValueChange={setSafetyAgreed}
            trackColor={{ false: '#d1d5db', true: '#86efac' }}
            thumbColor={safetyAgreed ? '#16a34a' : '#f4f3f4'}
          />
          <View style={styles.safetyTextWrap}>
            <Text style={styles.safetyTitle}>Food Safety Certification *</Text>
            <Text style={styles.safetyDesc}>
              I certify that this food was prepared in a clean environment, handled
              hygienically, and stored properly. I have disclosed all known allergens.
            </Text>
          </View>
        </View>
        {errors.safetyAgreement && (
          <Text style={styles.errorText}>{errors.safetyAgreement}</Text>
        )}
      </Card>

      {submitError && (
        <Text style={styles.submitErrorText}>{submitError}</Text>
      )}

      <Button
        title="Publish Food Donation"
        onPress={handleSubmit}
        loading={isCreating}
        size="lg"
        style={styles.publishBtn}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: '#f9fafb',
    paddingBottom: 40,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: '#f9fafb',
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#111827',
    marginTop: 16,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  sectionCard: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 12,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 6,
  },
  foodTypeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  foodTypeBtn: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#ffffff',
    alignItems: 'center',
  },
  foodTypeBtnSelected: {
    borderColor: '#16a34a',
    backgroundColor: '#dcfce7',
  },
  foodTypeBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4b5563',
  },
  foodTypeBtnTextSelected: {
    color: '#15803d',
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
  },
  unitPicker: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 2,
  },
  unitBtn: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#f9fafb',
  },
  unitBtnSelected: {
    borderColor: '#16a34a',
    backgroundColor: '#16a34a',
  },
  unitBtnText: {
    fontSize: 12,
    color: '#4b5563',
  },
  unitBtnTextSelected: {
    color: '#ffffff',
    fontWeight: '700',
  },
  headerBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: '#dcfce7',
    borderRadius: 6,
  },
  gpsBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#15803d',
  },
  subtext: {
    fontSize: 12,
    color: '#6b7280',
    marginBottom: 10,
  },
  photoRow: {
    flexDirection: 'row',
    gap: 12,
  },
  photoThumbWrapper: {
    position: 'relative',
  },
  photoThumb: {
    width: 80,
    height: 80,
    borderRadius: 8,
    backgroundColor: '#e5e7eb',
  },
  photoDeleteBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: '#ffffff',
    borderRadius: 10,
  },
  addPhotoBox: {
    width: 80,
    height: 80,
    borderRadius: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#9ca3af',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f9fafb',
  },
  addPhotoText: {
    fontSize: 10,
    color: '#6b7280',
    marginTop: 4,
    fontWeight: '500',
  },
  safetyCard: {
    borderLeftWidth: 4,
    borderLeftColor: '#f59e0b',
  },
  safetyRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  safetyTextWrap: {
    flex: 1,
    marginLeft: 12,
  },
  safetyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
  },
  safetyDesc: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 2,
    lineHeight: 16,
  },
  errorText: {
    fontSize: 12,
    color: '#ef4444',
    marginTop: 8,
  },
  gpsSuccessText: {
    fontSize: 12,
    color: '#15803d',
    backgroundColor: '#f0fdf4',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    marginBottom: 10,
  },
  gpsErrorText: {
    fontSize: 12,
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    marginBottom: 10,
  },
  privacyWarnText: {
    fontSize: 12,
    color: '#92400e',
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    marginBottom: 8,
  },
  attributionText: {
    fontSize: 11,
    color: '#6b7280',
    marginBottom: 10,
  },
  submitErrorText: {
    fontSize: 13,
    color: '#b91c1c',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  publishBtn: {
    marginTop: 10,
  },
});
